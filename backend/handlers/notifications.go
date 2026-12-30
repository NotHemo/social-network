// Phase 1 shared infra, Phase 2 (Person 1: notifications delivery)

package handlers

import (
	"encoding/json"
	"log"
	"time"

	"net/http"

	"social-network/backend/httpx"
	"social-network/backend/models"
	"social-network/backend/services"
	"social-network/backend/websocket"
)

type NotificationHandlers struct {
	Notifications *services.NotificationService
	Hub           *websocket.Hub
}

// notificationResponse is the wire shape for a notification, over both REST
// and the WebSocket "notification" envelope (built in users.go's notify
// helper) — the frontend renders one type regardless of which delivered it.
// Payload is decoded to a real JSON value here rather than left as the raw
// string models.Notification stores, so the client gets a nested object
// instead of a JSON string it would have to parse a second time.
type notificationResponse struct {
	ID        int64           `json:"id"`
	Type      string          `json:"type"`
	Payload   json.RawMessage `json:"payload"`
	IsRead    bool            `json:"is_read"`
	CreatedAt time.Time       `json:"created_at"`
}

func toNotificationResponse(n models.Notification) notificationResponse {
	return notificationResponse{
		ID: n.ID, Type: n.Type, Payload: json.RawMessage(n.Payload),
		IsRead: n.IsRead, CreatedAt: n.CreatedAt,
	}
}

// List is GET /api/notifications, newest first.
func (h *NotificationHandlers) List(w http.ResponseWriter, r *http.Request) {
	viewer, ok := currentUser(w, r)
	if !ok {
		return
	}
	notifs, err := h.Notifications.ListForUser(viewer.ID)
	if err != nil {
		internal(w, "list notifications", err)
		return
	}

	out := make([]notificationResponse, len(notifs))
	for i, n := range notifs {
		out[i] = toNotificationResponse(n)
	}
	httpx.WriteJSON(w, http.StatusOK, out)
}

// MarkRead is POST /api/notifications/{id}/read. Scoped to the viewer, so
// one user can't mark another's notification read.
func (h *NotificationHandlers) MarkRead(w http.ResponseWriter, r *http.Request) {
	viewer, ok := currentUser(w, r)
	if !ok {
		return
	}
	id, ok := requireID(w, r, "id", "invalid notification id")
	if !ok {
		return
	}
	if err := h.Notifications.MarkRead(id, viewer.ID); err != nil {
		internal(w, "mark notification read", err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func (h *NotificationHandlers) Delete(w http.ResponseWriter, r *http.Request) {
	viewer, ok := currentUser(w, r)
	if !ok {
		return
	}
	id, ok := requireID(w, r, "id", "invalid notification id")
	if !ok {
		return
	}
	if err := h.Notifications.Delete(id, viewer.ID); err != nil {
		internal(w, "delete notification", err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

// notificationBatchRequest is the body of POST /api/notifications/batch.
type notificationBatchRequest struct {
	IDs    []int64 `json:"ids"`
	Action string  `json:"action"`
}

// Batch is POST /api/notifications/batch: {"ids": [...], "action": "read" |
// "unread" | "delete"}. One request for the notifications page's bulk actions
// and the bell's "Mark all as read", instead of a request per notification.
// Scoped to the viewer; ids that are not theirs are skipped, and the response
// lists the ids that actually changed. The viewer's other tabs are told too.
func (h *NotificationHandlers) Batch(w http.ResponseWriter, r *http.Request) {
	viewer, ok := currentUser(w, r)
	if !ok {
		return
	}
	var req notificationBatchRequest
	if !decodeJSON(w, r, &req) {
		return
	}
	if len(req.IDs) == 0 || len(req.IDs) > services.MaxNotificationBatch {
		httpx.WriteError(w, models.ErrValidation, "ids must list between 1 and 500 notifications")
		return
	}
	for _, id := range req.IDs {
		if id <= 0 {
			httpx.WriteError(w, models.ErrValidation, "invalid notification id")
			return
		}
	}

	var changed []int64
	var err error
	switch req.Action {
	case "read", "unread":
		changed, err = h.Notifications.SetRead(viewer.ID, req.IDs, req.Action == "read")
	case "delete":
		changed, err = h.Notifications.DeleteMany(viewer.ID, req.IDs)
	default:
		httpx.WriteError(w, models.ErrValidation, `action must be "read", "unread" or "delete"`)
		return
	}
	if err != nil {
		internal(w, "notification batch", err)
		return
	}

	pushNotificationsUpdate(h.Hub, viewer.ID, req.Action, changed)
	httpx.WriteJSON(w, http.StatusOK, map[string]any{"action": req.Action, "ids": changed})
}

// sendNotification stores a notification and pushes it live if the recipient
// has a socket open. It is the one path every feature's notify goes through,
// so a live push and GET /api/notifications always carry the same shape. A
// delivery failure is not fatal: the row is saved and the bell picks it up on
// the next fetch.
func sendNotification(notifications *services.NotificationService, hub *websocket.Hub, userID int64, notifType string, payload any) {
	notif, err := notifications.CreateNotification(userID, notifType, payload)
	if err != nil {
		log.Printf("notify: create %s: %v", notifType, err)
		return
	}
	if hub == nil {
		return
	}
	// Same conversion GET /api/notifications uses, so the client gets the
	// payload as an object rather than a JSON string to parse a second time.
	env, err := websocket.NewEnvelope(websocket.TypeNotification, toNotificationResponse(notif))
	if err != nil {
		log.Printf("notify: envelope %s: %v", notifType, err)
		return
	}
	if err := hub.SendToUser(userID, env); err != nil {
		log.Printf("notify: send %s: %v", notifType, err)
	}
}

// pushNotificationsUpdate tells every tab userID has open that these
// notifications were marked read or unread, or deleted, so views that did not
// make the change catch up. Nothing is sent when nothing changed.
func pushNotificationsUpdate(hub *websocket.Hub, userID int64, action string, ids []int64) {
	if hub == nil || len(ids) == 0 {
		return
	}
	env, err := websocket.NewEnvelope(websocket.TypeNotificationsUpdate, map[string]any{"action": action, "ids": ids})
	if err != nil {
		log.Printf("notifications update: envelope: %v", err)
		return
	}
	if err := hub.SendToUser(userID, env); err != nil {
		log.Printf("notifications update: send: %v", err)
	}
}
