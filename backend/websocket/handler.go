// Phase 1 (Person 2: WebSocket hub)

package websocket

import (
	"log"
	"net/http"
	"time"

	gws "github.com/gorilla/websocket"

	"social-network/backend/middleware"
)

// readyPayload carries the authenticated user id, giving the frontend one
// definite point at which auth is confirmed.
type readyPayload struct {
	UserID int64 `json:"user_id"`
}

// ServeHTTP upgrades the request and runs the connection until it closes.
// Auth failure is reported after the upgrade, by closing with 4401.
func (h *Hub) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	// Phase 1 (Person 1: session lookup) — identity comes from here, never the client.
	user, authErr := middleware.UserFromRequest(r, h.sessions, h.users)

	// The keepalive loop needs the session id to re-check it. Never log it.
	var sessionID string
	if cookie, err := r.Cookie(middleware.CookieName); err == nil {
		sessionID = cookie.Value
	}

	conn, err := h.upgrader.Upgrade(w, r, nil)
	if err != nil {
		// Upgrade already wrote the HTTP error, including CheckOrigin's 403.
		return
	}

	if authErr != nil || sessionID == "" {
		rejectUnauthorized(conn)
		return
	}

	client := &Client{
		hub:       h,
		conn:      conn,
		userID:    user.ID,
		sessionID: sessionID,
		send:      make(chan Envelope, sendBuffer),
		done:      make(chan struct{}),
	}

	ready, err := NewEnvelope(TypeReady, readyPayload{UserID: user.ID})
	if err != nil {
		log.Printf("ws: build ready envelope: %v", err)
		rejectInternal(conn)
		return
	}

	// Queued before the goroutines start, so "ready" is the first thing the
	// client receives on every connection and reconnection.
	client.send <- ready

	// Blocks for the connection's lifetime; net/http already gives this
	// request its own goroutine.
	h.serve(client)
}

// rejectUnauthorized closes with 4401 without starting the goroutines, so a
// caller with no session never holds a live connection open.
func rejectUnauthorized(conn *gws.Conn) {
	closeWith(conn, CloseUnauthorized, "authentication required")
}

func rejectInternal(conn *gws.Conn) {
	closeWith(conn, gws.CloseInternalServerErr, "internal error")
}

func closeWith(conn *gws.Conn, code int, text string) {
	defer conn.Close()

	if err := conn.SetWriteDeadline(time.Now().Add(writeWait)); err != nil {
		return
	}
	// Best effort: we are closing regardless of whether the frame lands.
	_ = conn.WriteMessage(gws.CloseMessage, gws.FormatCloseMessage(code, text))
}
