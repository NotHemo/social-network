// Phase 1 (Person 2: WebSocket hub)

package websocket

import (
	"encoding/json"
	"fmt"

	"social-network/backend/models"
)

const (
	TypePrivateMessage = "private_message"
	TypeGroupMessage   = "group_message"
	TypeNotification   = "notification"
	TypeTyping         = "typing"
	TypeError          = "error"
	TypeReady          = "ready"
	TypeMessageAck     = "message_ack"
	TypeMarkRead       = "mark_read"
	TypeMessagesSeen   = "messages_seen"
	// The second tick: these messages reached the recipient's browser.
	TypeMessagesDelivered = "messages_delivered"
	TypePresence          = "presence"
	TypePresenceSnap      = "presence_snapshot"
	// Sent by a client that started listening for presence late, to get the
	// snapshot it missed at connect.
	TypePresenceRequest = "presence_request"
	// Sent to someone whose follow request was just answered: their follow
	// state towards that user changed while they may be looking at them.
	TypeFollowUpdate = "follow_update"
	// Sent to every tab of a user after notifications were marked read or
	// unread, or deleted, so the bell and the notifications page agree.
	TypeNotificationsUpdate = "notifications_update"
)

// The session is gone
const CloseUnauthorized = 4401

type Envelope struct {
	Type    string          `json:"type"`
	Payload json.RawMessage `json:"payload"`
}

// NewEnvelope marshals payload into an Envelope, so callers pass a struct
// instead of marshaling by hand at every call site.
func NewEnvelope(msgType string, payload any) (Envelope, error) {
	// A nil payload becomes {} rather than null, so the frontend can always
	// treat payload as an object.
	if payload == nil {
		return Envelope{Type: msgType, Payload: json.RawMessage(`{}`)}, nil
	}

	raw, err := json.Marshal(payload)
	if err != nil {
		return Envelope{}, fmt.Errorf("marshal %q payload: %w", msgType, err)
	}
	return Envelope{Type: msgType, Payload: raw}, nil
}

// Keep messages generic: no SQL, no paths, no internal error text.
func ErrorEnvelope(code, message string) Envelope {
	// Two strings cannot fail to marshal, so there is no error path here.
	raw, _ := json.Marshal(models.ErrorBody{Code: code, Message: message})
	return Envelope{Type: TypeError, Payload: raw}
}
