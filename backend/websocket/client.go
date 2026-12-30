// Phase 1 (Person 2: WebSocket hub)

package websocket

import (
	"encoding/json"
	"errors"
	"log"
	"sync"
	"time"

	gws "github.com/gorilla/websocket"

	"social-network/backend/models"
	"social-network/backend/services"
)

const (
	// How long a single write may take before the connection is considered dead.
	writeWait = 10 * time.Second

	// How long we wait to hear from the client. Every pong pushes the read
	// deadline this far forward again.
	pongWait = 60 * time.Second

	// Must be shorter than pongWait, or the read deadline would expire on a
	// healthy connection before we ever pinged it.
	pingPeriod = (pongWait * 9) / 10

	// Caps one inbound frame so a client cannot exhaust memory.
	maxMessageSize = 8 << 10 // 8 KiB

	// Outbound messages that may queue before a connection is dropped as slow.
	sendBuffer = 32

	// Caps the upgrade itself.
	handshakeTimeout = 10 * time.Second
)

// Client is one open WebSocket connection. A connection allows exactly one
// concurrent reader and one writer, so it gets exactly two goroutines.
type Client struct {
	hub    *Hub
	conn   *gws.Conn
	userID int64

	// Re-checked on every ping tick so logging out kills the socket.
	// Never log this value.
	sessionID string

	send chan Envelope

	// done is closed once, by shutdown. send is never closed: a sender racing
	// a close would panic, whereas a select on done is safe from anywhere.
	done      chan struct{}
	closeOnce sync.Once

	closeMu   sync.Mutex
	closeCode int
	closeText string
}

// shutdown records the close code and signals both goroutines to stop.
// Safe from any goroutine; only the first call wins.
func (c *Client) shutdown(code int, text string) {
	c.closeOnce.Do(func() {
		c.closeMu.Lock()
		c.closeCode, c.closeText = code, text
		c.closeMu.Unlock()
		close(c.done)
	})
}

// enqueue queues one outbound message. It never blocks: a connection that is
// not draining gets dropped rather than holding up the sender.
func (c *Client) enqueue(env Envelope) {
	select {
	case <-c.done:
		return // already shutting down
	default:
	}

	select {
	case c.send <- env:
	case <-c.done:
	default:
		// A full buffer means this client is not reading. Drop it instead of
		// letting one stalled browser block delivery to everyone else.
		c.shutdown(gws.CloseTryAgainLater, "send buffer full")
	}
}

// readLoop is the only goroutine that reads from the connection.
func (c *Client) readLoop() {
	defer c.shutdown(gws.CloseNormalClosure, "")

	c.conn.SetReadLimit(maxMessageSize)
	if err := c.conn.SetReadDeadline(time.Now().Add(pongWait)); err != nil {
		return
	}

	// Each pong pushes the read deadline forward. When pongs stop the next
	// read fails, which is how a client that vanished gets cleaned up.
	c.conn.SetPongHandler(func(string) error {
		return c.conn.SetReadDeadline(time.Now().Add(pongWait))
	})

	for {
		_, data, err := c.conn.ReadMessage()
		if err != nil {
			// Clean close, read timeout, or oversized frame.
			return
		}

		var env Envelope
		if err := json.Unmarshal(data, &env); err != nil {
			// A sender bug, not a reason to tear down an authenticated socket.
			c.enqueue(ErrorEnvelope(models.ErrValidation, "malformed message"))
			continue
		}

		c.hub.dispatch(c, env)
	}
}

// writeLoop is the only goroutine that writes to the connection.
func (c *Client) writeLoop() {
	ticker := time.NewTicker(pingPeriod)
	defer ticker.Stop()

	for {
		select {
		case env := <-c.send:
			if err := c.writeJSON(env); err != nil {
				c.shutdown(gws.CloseNormalClosure, "")
				return
			}

		case <-ticker.C:
			// Without this a socket outlives its session: the user logs out,
			// the row is deleted, and the socket keeps delivering. Only a
			// confirmed missing/expired session closes the socket a
			// transient lookup error (e.g. a busy database) is not the same
			// thing and should not evict someone who is still logged in.
			if _, err := c.hub.sessions.Get(c.sessionID); err != nil {
				if errors.Is(err, services.ErrSessionNotFound) {
					c.shutdown(CloseUnauthorized, "session ended")
					c.writeClose()
					return
				}
				log.Printf("ws: session check failed, keeping connection open: %v", err)
			}

			if err := c.writePing(); err != nil {
				c.shutdown(gws.CloseNormalClosure, "")
				return
			}

		case <-c.done:
			c.writeClose()
			return
		}
	}
}

func (c *Client) writeJSON(env Envelope) error {
	if err := c.conn.SetWriteDeadline(time.Now().Add(writeWait)); err != nil {
		return err
	}
	return c.conn.WriteJSON(env)
}

func (c *Client) writePing() error {
	if err := c.conn.SetWriteDeadline(time.Now().Add(writeWait)); err != nil {
		return err
	}
	return c.conn.WriteMessage(gws.PingMessage, nil)
}

// writeClose sends the close frame carrying whatever code shutdown recorded.
// Called only from writeLoop, so it is still the single writer.
func (c *Client) writeClose() {
	c.closeMu.Lock()
	code, text := c.closeCode, c.closeText
	c.closeMu.Unlock()

	if err := c.conn.SetWriteDeadline(time.Now().Add(writeWait)); err != nil {
		return
	}
	// Best effort: the peer may be gone and we are closing either way.
	_ = c.conn.WriteMessage(gws.CloseMessage, gws.FormatCloseMessage(code, text))
}

// serve registers the connection, runs both goroutines, and returns only once
// both have exited and the connection is deregistered.
func (h *Hub) serve(c *Client) {
	h.register(c)
	defer h.unregister(c)

	var wg sync.WaitGroup
	wg.Add(2)
	go func() {
		defer wg.Done()
		c.writeLoop()
	}()
	go func() {
		defer wg.Done()
		c.readLoop()
	}()

	// Whichever loop exits first closes done; closing the conn unblocks the
	// other, and wg.Wait is what guarantees no goroutine outlives it.
	<-c.done
	c.conn.Close()
	wg.Wait()
}
