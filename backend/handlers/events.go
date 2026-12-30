// Phase 2 (Person 2: events)

package handlers

import (
	"errors"
	"log"
	"net/http"
	"time"

	"social-network/backend/httpx"
	"social-network/backend/models"
	"social-network/backend/services"
	"social-network/backend/websocket"
)

// EventHandlers serves group events and RSVPs.
type EventHandlers struct {
	Events        *services.EventService
	Groups        *services.GroupService
	Notifications *services.NotificationService
	Hub           *websocket.Hub
}

// List is GET /api/groups/{id}/events, members only.
func (h *EventHandlers) List(w http.ResponseWriter, r *http.Request) {
	viewer, groupID, ok := h.requireMember(w, r)
	if !ok {
		return
	}
	events, err := h.Events.ListForGroup(viewer.ID, groupID)
	if err != nil {
		internal(w, "list events", err)
		return
	}
	httpx.WriteJSON(w, http.StatusOK, events)
}

// Create is POST /api/groups/{id}/events. Every member is notified except the
// creator, who does not need telling about their own event.
func (h *EventHandlers) Create(w http.ResponseWriter, r *http.Request) {
	viewer, groupID, ok := h.requireMember(w, r)
	if !ok {
		return
	}

	var req struct {
		Title       string `json:"title"`
		Description string `json:"description"`
		EventAt     string `json:"event_at"`
	}
	if !decodeJSON(w, r, &req) {
		return
	}

	title, ok := trimmed(req.Title, 100)
	if !ok {
		httpx.WriteError(w, models.ErrValidation, "title is required and must be under 100 characters")
		return
	}
	description, fits := optionalText(&req.Description, 1000)
	if !fits {
		httpx.WriteError(w, models.ErrValidation, "description must be under 1000 characters")
		return
	}
	body := ""
	if description != nil {
		body = *description
	}

	eventAt, err := time.Parse(time.RFC3339, req.EventAt)
	if err != nil {
		httpx.WriteError(w, models.ErrValidation, "event_at must be an RFC 3339 timestamp")
		return
	}
	// A gathering that already happened cannot be attended, yet its Going /
	// Not going buttons would still be live and would still notify every
	// member. Checked here and not only in the composer, because the composer
	// is not the only thing that can call this.
	if !eventAt.After(time.Now()) {
		httpx.WriteError(w, models.ErrValidation, "the date and time must be in the future")
		return
	}

	id, err := h.Events.Create(groupID, viewer.ID, title, body, eventAt)
	if err != nil {
		internal(w, "create event", err)
		return
	}
	event, err := h.Events.GetByID(viewer.ID, id)
	if err != nil {
		internal(w, "reload event", err)
		return
	}

	h.notifyMembers(groupID, viewer, event)
	httpx.WriteJSON(w, http.StatusCreated, event)
}

// RSVP is PUT /api/events/{id}/rsvp. PUT rather than POST because a user has
// exactly one response and setting it twice must not add a second row.
func (h *EventHandlers) RSVP(w http.ResponseWriter, r *http.Request) {
	viewer, ok := currentUser(w, r)
	if !ok {
		return
	}
	eventID, ok := requireID(w, r, "id", "invalid event id")
	if !ok {
		return
	}

	var req struct {
		Response string `json:"response"`
	}
	if !decodeJSON(w, r, &req) {
		return
	}
	if req.Response != models.RSVPGoing && req.Response != models.RSVPNotGoing {
		httpx.WriteError(w, models.ErrValidation, "response must be going or not_going")
		return
	}

	event, err := h.Events.GetByID(viewer.ID, eventID)
	if errors.Is(err, services.ErrEventNotFound) {
		httpx.WriteError(w, models.ErrNotFound, "event not found")
		return
	}
	if err != nil {
		internal(w, "event lookup", err)
		return
	}

	// Membership is re-checked against the event's group rather than inherited
	// from the lookup: an event ID is guessable, the group is what grants access.
	member, err := h.Groups.IsMember(viewer.ID, event.GroupID)
	if err != nil {
		internal(w, "membership check", err)
		return
	}
	if !member {
		httpx.WriteError(w, models.ErrNotFound, "event not found")
		return
	}

	if err := h.Events.SetResponse(eventID, viewer.ID, req.Response); err != nil {
		internal(w, "set rsvp", err)
		return
	}
	updated, err := h.Events.GetByID(viewer.ID, eventID)
	if err != nil {
		internal(w, "reload event", err)
		return
	}
	httpx.WriteJSON(w, http.StatusOK, updated)
}

func (h *EventHandlers) requireMember(w http.ResponseWriter, r *http.Request) (models.User, int64, bool) {
	viewer, ok := currentUser(w, r)
	if !ok {
		return models.User{}, 0, false
	}
	groupID, ok := requireID(w, r, "id", "invalid group id")
	if !ok {
		return models.User{}, 0, false
	}
	member, err := h.Groups.IsMember(viewer.ID, groupID)
	if err != nil {
		internal(w, "membership check", err)
		return models.User{}, 0, false
	}
	if !member {
		httpx.WriteError(w, models.ErrNotFound, "group not found")
		return models.User{}, 0, false
	}
	return viewer, groupID, true
}

func (h *EventHandlers) notifyMembers(groupID int64, creator models.User, event models.Event) {
	title, err := h.Groups.Title(groupID)
	if err != nil {
		log.Printf("event notify: group title: %v", err)
		return
	}
	memberIDs, err := h.Groups.MemberIDs(groupID)
	if err != nil {
		log.Printf("event notify: members: %v", err)
		return
	}

	payload := map[string]any{
		"event_id":    event.ID,
		"group_id":    groupID,
		"group_title": title,
		"event_title": event.Title,
		"event_at":    event.EventAt,
		"creator":     creator.ToSummary(),
	}
	for _, id := range memberIDs {
		if id == creator.ID {
			continue
		}
		notif, err := h.Notifications.CreateNotification(id, "group_event_created", payload)
		if err != nil {
			log.Printf("event notify: create: %v", err)
			continue
		}
		if h.Hub == nil {
			continue
		}
		// Same conversion GET /api/notifications uses see GroupHandlers.notify.
		env, err := websocket.NewEnvelope(websocket.TypeNotification, toNotificationResponse(notif))
		if err != nil {
			log.Printf("event notify: envelope: %v", err)
			continue
		}
		if err := h.Hub.SendToUser(id, env); err != nil {
			log.Printf("event notify: send: %v", err)
		}
	}
}
