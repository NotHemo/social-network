// Phase 1 (Person 2: WebSocket hub)

package websocket

import (
	"encoding/json"
	"log"
	"net/http"
	"sync"

	gws "github.com/gorilla/websocket"

	"social-network/backend/models"
	"social-network/backend/services"
)

// Inbound is what a handler receives. UserID is the connection's authenticated
// identity — never read a user id out of Payload.
type Inbound struct {
	UserID  int64
	Payload json.RawMessage
	client  *Client
}

// Reply sends one envelope to the originating connection only. This is how
// message_ack reaches the sending tab without the sender's other tabs seeing
// an ack for a temp_id they never issued.
func (in Inbound) Reply(env Envelope) {
	in.client.enqueue(env)
}

// InboundHandler handles one inbound message type.
type InboundHandler func(in Inbound) error

// Hub is the connection registry. clients maps a user ID to every connection
// that user has open, because one account can be logged in from several tabs.
type Hub struct {
	sessions *services.SessionService
	users    *services.UserService
	upgrader gws.Upgrader

	mu      sync.RWMutex
	clients map[int64]map[*Client]struct{}
	// Phase 2 (Person 2: group rooms) — a second map of this shape, keyed by group ID.

	handlersMu sync.RWMutex
	handlers   map[string]InboundHandler

	// canSee decides whether viewer may see subject's online status. Nil
	// means presence is never shared.
	canSee func(viewer, subject int64) bool
	// onUserOnline runs when a user's first connection arrives. Nil means
	// nothing extra happens.
	onUserOnline func(userID int64)
}

// SetPresenceFilter installs the rule for who sees whose online status. Call
// it at startup, before the hub serves any connection.
func (h *Hub) SetPresenceFilter(fn func(viewer, subject int64) bool) {
	h.canSee = fn
}

// SetUserOnlineHook installs what to run when a user's first connection
// arrives — the chat marks their waiting messages delivered there. Call it at
// startup, before the hub serves any connection.
func (h *Hub) SetUserOnlineHook(fn func(userID int64)) {
	h.onUserOnline = fn
}

// IsOnline reports whether the user has at least one connection open, which
// is what "delivered" means for a message going out right now.
func (h *Hub) IsOnline(userID int64) bool {
	h.mu.RLock()
	defer h.mu.RUnlock()
	return len(h.clients[userID]) > 0
}

// NewHub builds the hub. allowedOrigin is the exact browser origin permitted
// to open a socket — pass the same FRONTEND_ORIGIN value CORS uses.
func NewHub(sessions *services.SessionService, users *services.UserService, allowedOrigin string) *Hub {
	h := &Hub{
		sessions: sessions,
		users:    users,
		clients:  make(map[int64]map[*Client]struct{}),
		handlers: make(map[string]InboundHandler),
	}
	// A tab can start listening for presence after its socket connected, and
	// so miss the snapshot sent at connect; it asks again with this.
	h.handlers[TypePresenceRequest] = func(in Inbound) error {
		h.sendPresenceSnapshot(in.client)
		return nil
	}

	h.upgrader = gws.Upgrader{
		// Caps the handshake, so a client that stalls mid-upgrade cannot tie
		// up a request goroutine.
		HandshakeTimeout: handshakeTimeout,

		CheckOrigin: func(r *http.Request) bool {
			// Exact match, no wildcard. A browser always sends Origin on a WS
			// handshake, so an absent one means the caller is not a browser.
			origin := r.Header.Get("Origin")
			return origin != "" && origin == allowedOrigin
		},
	}
	return h
}

// Handle registers the handler for one inbound message type. Call it at
// startup, before the hub serves any connection.
func (h *Hub) Handle(msgType string, handler InboundHandler) {
	// Phase 2 (Person 2: chat) — handlers close over the service that persists to SQLite.
	h.handlersMu.Lock()
	defer h.handlersMu.Unlock()
	h.handlers[msgType] = handler
}

// SendToUser delivers env to every connection belonging to userID. Zero open
// connections is NOT an error and returns nil — do not build a retry loop.
func (h *Hub) SendToUser(userID int64, env Envelope) error {
	// Copy under the read lock, then release before queueing: queueing can
	// drop a stalled connection, which would stall every other sender.
	h.mu.RLock()
	conns := make([]*Client, 0, len(h.clients[userID]))
	for c := range h.clients[userID] {
		conns = append(conns, c)
	}
	h.mu.RUnlock()

	for _, c := range conns {
		c.enqueue(env)
	}
	// Always nil today; the error exists so Phase 2 can report a real failure.
	return nil
}

// ConnectedUsers reports how many distinct users have a connection open.
func (h *Hub) ConnectedUsers() int {
	h.mu.RLock()
	defer h.mu.RUnlock()
	return len(h.clients)
}

func (h *Hub) register(c *Client) {
	h.mu.Lock()
	conns, ok := h.clients[c.userID]
	if !ok {
		conns = make(map[*Client]struct{})
		h.clients[c.userID] = conns
	}
	cameOnline := len(conns) == 0
	conns[c] = struct{}{}
	h.mu.Unlock()

	// Presence goes out after the lock is released: sending takes it again.
	h.sendPresenceSnapshot(c)
	if cameOnline {
		h.broadcastPresence(c.userID, true)
		if h.onUserOnline != nil {
			h.onUserOnline(c.userID)
		}
	}
}

func (h *Hub) unregister(c *Client) {
	h.mu.Lock()
	conns, ok := h.clients[c.userID]
	if !ok {
		h.mu.Unlock()
		return
	}
	delete(conns, c)

	// Drop the user's entry with their last connection, so the map does not
	// keep one empty set per user who has ever connected.
	wentOffline := len(conns) == 0
	if wentOffline {
		delete(h.clients, c.userID)
	}
	h.mu.Unlock()

	// Only the last tab closing means offline; a second tab keeps them online.
	if wentOffline {
		h.broadcastPresence(c.userID, false)
	}
}

// onlineIDs snapshots who is connected right now.
func (h *Hub) onlineIDs() []int64 {
	h.mu.RLock()
	defer h.mu.RUnlock()
	ids := make([]int64, 0, len(h.clients))
	for id := range h.clients {
		ids = append(ids, id)
	}
	return ids
}

// sendPresenceSnapshot tells one new connection who is online, filtered to
// the people whose status it is allowed to see.
func (h *Hub) sendPresenceSnapshot(c *Client) {
	visible := []int64{}
	if h.canSee != nil {
		for _, id := range h.onlineIDs() {
			if id != c.userID && h.canSee(c.userID, id) {
				visible = append(visible, id)
			}
		}
	}
	env, err := NewEnvelope(TypePresenceSnap, map[string]any{"online": visible})
	if err != nil {
		return
	}
	c.enqueue(env)
}

// RefreshPresence tells a and b each other's online status again after their
// relationship changed (a follow, an accepted request, an unfollow, a removed
// follower). Who may see whom was otherwise only worked out at connect, so a
// new connection stayed "offline" and a severed one "online" until a reconnect.
//
// Visibility (a DB query) is decided first, with no lock held. Whether the
// subject is online is then read and the event queued inside one read-locked
// section, so a tab opening or closing at the same moment cannot slip between
// the check and the send: register/unregister change the map under the write
// lock and broadcast afterwards, so their newer event always lands after this.
func (h *Hub) RefreshPresence(a, b int64) {
	for _, pair := range [2][2]int64{{a, b}, {b, a}} {
		viewer, subject := pair[0], pair[1]
		visible := h.canSee != nil && h.canSee(viewer, subject)

		h.mu.RLock()
		online := visible && len(h.clients[subject]) > 0
		env, err := NewEnvelope(TypePresence, map[string]any{"user_id": subject, "online": online})
		if err == nil {
			// enqueue never blocks, so it is safe under the read lock.
			for c := range h.clients[viewer] {
				c.enqueue(env)
			}
		}
		h.mu.RUnlock()
	}
}

// broadcastPresence announces subject going online or offline, only to the
// connected users allowed to see it.
func (h *Hub) broadcastPresence(subject int64, online bool) {
	if h.canSee == nil {
		return
	}
	env, err := NewEnvelope(TypePresence, map[string]any{"user_id": subject, "online": online})
	if err != nil {
		return
	}
	for _, id := range h.onlineIDs() {
		if id != subject && h.canSee(id, subject) {
			_ = h.SendToUser(id, env)
		}
	}
}

// dispatch routes one inbound message to its registered handler.
func (h *Hub) dispatch(c *Client, env Envelope) {
	h.handlersMu.RLock()
	handler, ok := h.handlers[env.Type]
	h.handlersMu.RUnlock()

	if !ok {
		c.enqueue(ErrorEnvelope(models.ErrValidation, "unsupported message type"))
		return
	}

	// A handler panic must not take down the whole process — readLoop calls
	// dispatch directly, with no goroutine boundary of its own to catch it.
	defer func() {
		if r := recover(); r != nil {
			log.Printf("ws: handler for %q panicked: %v", env.Type, r)
			c.enqueue(ErrorEnvelope(models.ErrInternal, "could not process message"))
		}
	}()

	// The authenticated userID is passed explicitly; the payload is never
	// trusted to say who sent it.
	if err := handler(Inbound{UserID: c.userID, Payload: env.Payload, client: c}); err != nil {
		// Real error to the server log, generic message to the client.
		log.Printf("ws: handler for %q failed: %v", env.Type, err)
		c.enqueue(ErrorEnvelope(models.ErrInternal, "could not process message"))
	}
}

// SendToUsers delivers env to every connection of every listed user.
//
// Group broadcast passes a member list queried at send time. The hub keeps no
// room roster on purpose: a cached one would keep delivering to someone who
// just left until it was invalidated, and this cannot.
func (h *Hub) SendToUsers(userIDs []int64, env Envelope) error {
	for _, id := range userIDs {
		if err := h.SendToUser(id, env); err != nil {
			return err
		}
	}
	return nil
}
