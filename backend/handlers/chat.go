// Phase 2 (Person 2: private and group chat)

package handlers

import (
	"encoding/json"
	"errors"
	"log"
	"net/http"
	"time"

	"social-network/backend/httpx"
	"social-network/backend/models"
	"social-network/backend/services"
	"social-network/backend/websocket"
)

// ChatHandlers serves chat history over HTTP and live messages over the hub.
type ChatHandlers struct {
	Messages *services.MessageService
	Groups   *services.GroupService
	Users    *services.UserService
	Hub      *websocket.Hub
}

// maxMessageRunes caps one chat message, enforced before persisting.
const maxMessageRunes = 2000

// Conversations is GET /api/conversations.
func (h *ChatHandlers) Conversations(w http.ResponseWriter, r *http.Request) {
	viewer, ok := currentUser(w, r)
	if !ok {
		return
	}
	list, err := h.Messages.Conversations(viewer.ID)
	if err != nil {
		internal(w, "conversations", err)
		return
	}
	httpx.WriteJSON(w, http.StatusOK, list)
}

// Contacts is GET /api/chat/contacts: everyone the viewer may message, so a
// conversation can be started with anyone they follow or who follows them.
func (h *ChatHandlers) Contacts(w http.ResponseWriter, r *http.Request) {
	viewer, ok := currentUser(w, r)
	if !ok {
		return
	}
	list, err := h.Messages.Contacts(viewer.ID)
	if err != nil {
		internal(w, "chat contacts", err)
		return
	}
	httpx.WriteJSON(w, http.StatusOK, list)
}

// PrivateHistory is GET /api/messages/{userId}. Reading a conversation marks
// the other side's messages read, which is what clears the unread badge.
func (h *ChatHandlers) PrivateHistory(w http.ResponseWriter, r *http.Request) {
	viewer, ok := currentUser(w, r)
	if !ok {
		return
	}
	otherID, ok := requireID(w, r, "userId", "invalid user id")
	if !ok {
		return
	}

	eligible, err := h.Messages.CanSend(viewer.ID, otherID)
	if err != nil {
		internal(w, "chat eligibility", err)
		return
	}
	if !eligible {
		hasHistory, err := h.Messages.HasConversation(viewer.ID, otherID)
		if err != nil {
			internal(w, "chat history check", err)
			return
		}
		if !hasHistory {
			httpx.WriteError(w, models.ErrNotFound, "conversation not found")
			return
		}
	}

	before := queryInt64(r, "before")
	page, err := h.Messages.PrivateHistory(viewer.ID, otherID, before, queryInt(r, "limit", 50))
	if err != nil {
		internal(w, "private history", err)
		return
	}
	// Reading is a separate call (POST /api/messages/{userId}/read, or the
	// socket's mark_read): fetching history leaves read_at alone, so the page
	// can still see which messages were new — and asking for it twice, as
	// React does in development, gives the same answer both times.
	httpx.WriteJSON(w, http.StatusOK, page)
}

// GroupHistory is GET /api/groups/{id}/messages, members only.
func (h *ChatHandlers) GroupHistory(w http.ResponseWriter, r *http.Request) {
	viewer, ok := currentUser(w, r)
	if !ok {
		return
	}
	groupID, ok := requireID(w, r, "id", "invalid group id")
	if !ok {
		return
	}

	member, err := h.Groups.IsMember(viewer.ID, groupID)
	if err != nil {
		internal(w, "membership check", err)
		return
	}
	if !member {
		httpx.WriteError(w, models.ErrNotFound, "group not found")
		return
	}

	page, err := h.Messages.GroupHistory(groupID, queryInt64(r, "before"), queryInt(r, "limit", 50))
	if err != nil {
		internal(w, "group history", err)
		return
	}
	httpx.WriteJSON(w, http.StatusOK, page)
}

// RegisterSocketHandlers wires the inbound message types onto the hub. Call it
// at startup, before the hub serves any connection.
func (h *ChatHandlers) RegisterSocketHandlers(hub *websocket.Hub) {
	hub.Handle(websocket.TypePrivateMessage, h.onPrivateMessage)
	hub.Handle(websocket.TypeGroupMessage, h.onGroupMessage)
	hub.Handle(websocket.TypeTyping, h.onTyping)
	hub.Handle(websocket.TypeMarkRead, h.onMarkRead)
}

// MarkRead is POST /api/messages/{userId}/read: marks everything that user
// sent the viewer as read, just as opening the conversation does. It only ever
// touches messages addressed to the viewer, so it needs no eligibility check.
func (h *ChatHandlers) MarkRead(w http.ResponseWriter, r *http.Request) {
	viewer, ok := currentUser(w, r)
	if !ok {
		return
	}
	otherID, ok := requireID(w, r, "userId", "invalid user id")
	if !ok {
		return
	}
	if otherID == viewer.ID {
		httpx.WriteError(w, models.ErrValidation, "invalid user id")
		return
	}
	if err := h.markRead(viewer.ID, otherID); err != nil {
		internal(w, "mark read", err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

// markRead flips the peer's messages to read and, if any changed, tells the
// peer which ones so their "Seen" marker updates live.
// DeliverPending stamps everything waiting for userID as delivered and moves
// each sender's ticks along. Wired to the hub's first-connection hook.
func (h *ChatHandlers) DeliverPending(userID int64) {
	deliveries, err := h.Messages.MarkDelivered(userID)
	if err != nil {
		log.Printf("mark delivered: %v", err)
		return
	}
	for _, d := range deliveries {
		env, err := websocket.NewEnvelope(websocket.TypeMessagesDelivered, map[string]any{
			"to": userID, "ids": d.IDs, "delivered_at": d.At,
		})
		if err != nil {
			log.Printf("delivered envelope: %v", err)
			continue
		}
		if err := h.Hub.SendToUser(d.SenderID, env); err != nil {
			log.Printf("delivered send: %v", err)
		}
	}
}

// markRead turns the other side's ticks green — but only if both of them keep
// read receipts on. The read time itself is always stored: it is what clears
// the reader's own unread badge.
func (h *ChatHandlers) markRead(viewerID, peerID int64) error {
	ids, readAt, err := h.Messages.MarkConversationRead(viewerID, peerID)
	if err != nil || len(ids) == 0 {
		return err
	}
	shared, err := h.Users.ReceiptsShared(viewerID, peerID)
	if err != nil {
		return err
	}
	if !shared {
		return nil
	}
	env, err := websocket.NewEnvelope(websocket.TypeMessagesSeen, map[string]any{
		"by": viewerID, "ids": ids, "read_at": readAt,
	})
	if err != nil {
		return err
	}
	return h.Hub.SendToUser(peerID, env)
}

type inboundMarkRead struct {
	UserID int64 `json:"user_id"`
}

// onMarkRead is sent while a thread is open and a new message arrives in it.
// Marking only ever touches messages addressed to the connection's own user.
func (h *ChatHandlers) onMarkRead(in websocket.Inbound) error {
	var req inboundMarkRead
	if err := json.Unmarshal(in.Payload, &req); err != nil || req.UserID == 0 || req.UserID == in.UserID {
		return nil
	}
	return h.markRead(in.UserID, req.UserID)
}

type inboundPrivate struct {
	RecipientID int64  `json:"recipient_id"`
	Content     string `json:"content"`
	TempID      string `json:"temp_id"`
}

type inboundGroup struct {
	GroupID int64  `json:"group_id"`
	Content string `json:"content"`
	TempID  string `json:"temp_id"`
}

type inboundTyping struct {
	Scope       string `json:"scope"`
	RecipientID int64  `json:"recipient_id"`
	GroupID     int64  `json:"group_id"`
}

// onPrivateMessage persists then delivers. The follow check lives inside the
// INSERT, so it is re-evaluated for every message rather than once when the
// conversation was opened.
func (h *ChatHandlers) onPrivateMessage(in websocket.Inbound) error {
	var req inboundPrivate
	if err := json.Unmarshal(in.Payload, &req); err != nil {
		in.Reply(websocket.ErrorEnvelope(models.ErrValidation, "malformed private_message"))
		return nil
	}
	content, ok := trimmed(req.Content, maxMessageRunes)
	if !ok {
		in.Reply(websocket.ErrorEnvelope(models.ErrValidation, "message is empty or too long"))
		return nil
	}

	id, createdAt, err := h.Messages.SendPrivate(in.UserID, req.RecipientID, content)
	if errors.Is(err, services.ErrNotEligible) {
		// Same message whether the recipient exists or is simply not connected
		// to the sender: no user enumeration through the chat.
		in.Reply(websocket.ErrorEnvelope(models.ErrForbidden, "you cannot message this user"))
		return nil
	}
	if err != nil {
		return err
	}

	sender, err := h.Users.GetByID(in.UserID)
	if err != nil {
		return err
	}
	// Two ticks straight away when the recipient has a tab open; otherwise
	// the second tick waits for them to connect (see DeliverPending).
	var deliveredAt *time.Time
	if h.Hub.IsOnline(req.RecipientID) {
		at, err := h.Messages.MarkDeliveredNow(id)
		if err != nil {
			return err
		}
		deliveredAt = &at
	}
	out, err := websocket.NewEnvelope(websocket.TypePrivateMessage, models.Message{
		ID: id, Sender: sender.ToSummary(), RecipientID: &req.RecipientID,
		Content: content, CreatedAt: createdAt, DeliveredAt: deliveredAt,
	})
	if err != nil {
		return err
	}
	// The recipient's tabs, and the sender's other tabs so a second window
	// stays in step.
	if err := h.Hub.SendToUsers([]int64{req.RecipientID, in.UserID}, out); err != nil {
		return err
	}

	ack, err := websocket.NewEnvelope(websocket.TypeMessageAck, map[string]any{
		"temp_id": truncate(req.TempID, 64), "id": id, "created_at": createdAt,
		"scope": "private", "recipient_id": req.RecipientID, "delivered_at": deliveredAt,
	})
	if err != nil {
		return err
	}
	in.Reply(ack)
	return nil
}

// onGroupMessage persists then broadcasts to the member list as it stands at
// send time. No roster is cached, so someone who just left cannot receive this.
func (h *ChatHandlers) onGroupMessage(in websocket.Inbound) error {
	var req inboundGroup
	if err := json.Unmarshal(in.Payload, &req); err != nil {
		in.Reply(websocket.ErrorEnvelope(models.ErrValidation, "malformed group_message"))
		return nil
	}
	content, ok := trimmed(req.Content, maxMessageRunes)
	if !ok {
		in.Reply(websocket.ErrorEnvelope(models.ErrValidation, "message is empty or too long"))
		return nil
	}

	id, createdAt, err := h.Messages.SendGroup(in.UserID, req.GroupID, content)
	if errors.Is(err, services.ErrNotGroupMember) {
		in.Reply(websocket.ErrorEnvelope(models.ErrForbidden, "you are not a member of this group"))
		return nil
	}
	if err != nil {
		return err
	}

	sender, err := h.Users.GetByID(in.UserID)
	if err != nil {
		return err
	}
	memberIDs, err := h.Groups.MemberIDs(req.GroupID)
	if err != nil {
		return err
	}

	out, err := websocket.NewEnvelope(websocket.TypeGroupMessage, models.Message{
		ID: id, Sender: sender.ToSummary(), GroupID: &req.GroupID,
		Content: content, CreatedAt: createdAt,
	})
	if err != nil {
		return err
	}
	if err := h.Hub.SendToUsers(memberIDs, out); err != nil {
		return err
	}

	ack, err := websocket.NewEnvelope(websocket.TypeMessageAck, map[string]any{
		"temp_id": truncate(req.TempID, 64), "id": id, "created_at": createdAt,
		"scope": "group", "group_id": req.GroupID,
	})
	if err != nil {
		return err
	}
	in.Reply(ack)
	return nil
}

// onTyping forwards a transient hint. Nothing is persisted and nothing acked,
// but the same authorization applies: a non-member cannot make a room show
// them typing.
func (h *ChatHandlers) onTyping(in websocket.Inbound) error {
	var req inboundTyping
	if err := json.Unmarshal(in.Payload, &req); err != nil {
		return nil
	}
	sender, err := h.Users.GetByID(in.UserID)
	if err != nil {
		return err
	}

	switch req.Scope {
	case "private":
		eligible, err := h.Messages.CanSend(in.UserID, req.RecipientID)
		if err != nil || !eligible {
			return err
		}
		env, err := websocket.NewEnvelope(websocket.TypeTyping, map[string]any{
			"scope": "private", "from": sender.ToSummary(),
		})
		if err != nil {
			return err
		}
		return h.Hub.SendToUser(req.RecipientID, env)

	case "group":
		member, err := h.Groups.IsMember(in.UserID, req.GroupID)
		if err != nil || !member {
			return err
		}
		memberIDs, err := h.Groups.MemberIDs(req.GroupID)
		if err != nil {
			return err
		}
		env, err := websocket.NewEnvelope(websocket.TypeTyping, map[string]any{
			"scope": "group", "group_id": req.GroupID, "from": sender.ToSummary(),
		})
		if err != nil {
			return err
		}
		others := make([]int64, 0, len(memberIDs))
		for _, id := range memberIDs {
			if id != in.UserID {
				others = append(others, id)
			}
		}
		return h.Hub.SendToUsers(others, env)
	}
	return nil
}

// truncate caps an echoed client string so a huge temp_id is not reflected.
func truncate(s string, max int) string {
	r := []rune(s)
	if len(r) <= max {
		return s
	}
	return string(r[:max])
}
