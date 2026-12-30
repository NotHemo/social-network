// Phase 2 (Person 2: groups, invitations, join requests)

package handlers

import (
	"errors"
	"log"
	"net/http"

	"social-network/backend/httpx"
	"social-network/backend/models"
	"social-network/backend/services"
	"social-network/backend/websocket"
)

// GroupHandlers serves groups, membership, invitations and join requests.
type GroupHandlers struct {
	Groups        *services.GroupService
	Notifications *services.NotificationService
	Hub           *websocket.Hub
}

// Browse is GET /api/groups. Titles are public so a user can find a group and
// ask to join; contents are gated separately.
func (h *GroupHandlers) Browse(w http.ResponseWriter, r *http.Request) {
	viewer, ok := currentUser(w, r)
	if !ok {
		return
	}
	page, err := h.Groups.Browse(viewer.ID, queryInt64(r, "before"), queryInt(r, "limit", 50),
		r.URL.Query().Get("category"))
	if err != nil {
		internal(w, "browse groups", err)
		return
	}
	httpx.WriteJSON(w, http.StatusOK, page)
}

// Create is POST /api/groups.
func (h *GroupHandlers) Create(w http.ResponseWriter, r *http.Request) {
	viewer, ok := currentUser(w, r)
	if !ok {
		return
	}

	var req struct {
		Title       string `json:"title"`
		Description string `json:"description"`
		Category    string `json:"category"`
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

	id, err := h.Groups.Create(viewer.ID, title, body, req.Category)
	if err != nil {
		internal(w, "create group", err)
		return
	}
	group, err := h.Groups.GetByID(viewer.ID, id)
	if err != nil {
		internal(w, "reload group", err)
		return
	}
	httpx.WriteJSON(w, http.StatusCreated, group)
}

// Detail is GET /api/groups/{id}, visible to any signed-in user.
func (h *GroupHandlers) Detail(w http.ResponseWriter, r *http.Request) {
	viewer, ok := currentUser(w, r)
	if !ok {
		return
	}
	id, ok := requireID(w, r, "id", "invalid group id")
	if !ok {
		return
	}

	group, err := h.Groups.GetByID(viewer.ID, id)
	if errors.Is(err, services.ErrGroupNotFound) {
		httpx.WriteError(w, models.ErrNotFound, "group not found")
		return
	}
	if err != nil {
		internal(w, "group detail", err)
		return
	}
	httpx.WriteJSON(w, http.StatusOK, group)
}

// Update is PATCH /api/groups/{id}. Creator only; the service enforces it.
func (h *GroupHandlers) Update(w http.ResponseWriter, r *http.Request) {
	viewer, ok := currentUser(w, r)
	if !ok {
		return
	}
	id, ok := requireID(w, r, "id", "invalid group id")
	if !ok {
		return
	}

	var req struct {
		Title       string `json:"title"`
		Description string `json:"description"`
		Category    string `json:"category"`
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

	err := h.Groups.Update(viewer.ID, id, title, body, req.Category)
	// A non-owner is told the group is not there, matching how the members-only
	// sub-resources answer: never confirm what you may not touch.
	if errors.Is(err, services.ErrGroupNotFound) || errors.Is(err, services.ErrNotGroupOwner) {
		httpx.WriteError(w, models.ErrNotFound, "group not found")
		return
	}
	if err != nil {
		internal(w, "update group", err)
		return
	}
	group, err := h.Groups.GetByID(viewer.ID, id)
	if err != nil {
		internal(w, "reload group", err)
		return
	}
	httpx.WriteJSON(w, http.StatusOK, group)
}

// Delete is DELETE /api/groups/{id}. Creator only; the service enforces it.
func (h *GroupHandlers) Delete(w http.ResponseWriter, r *http.Request) {
	viewer, ok := currentUser(w, r)
	if !ok {
		return
	}
	id, ok := requireID(w, r, "id", "invalid group id")
	if !ok {
		return
	}

	err := h.Groups.Delete(viewer.ID, id)
	// A non-owner is told the group is not there, matching Update and the
	// members-only sub-resources: never confirm what you may not touch.
	if errors.Is(err, services.ErrGroupNotFound) || errors.Is(err, services.ErrNotGroupOwner) {
		httpx.WriteError(w, models.ErrNotFound, "group not found")
		return
	}
	if err != nil {
		internal(w, "delete group", err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

// Members is GET /api/groups/{id}/members, members only.
func (h *GroupHandlers) Members(w http.ResponseWriter, r *http.Request) {
	_, id, ok := h.requireMember(w, r)
	if !ok {
		return
	}
	members, err := h.Groups.Members(id)
	if err != nil {
		internal(w, "group members", err)
		return
	}
	httpx.WriteJSON(w, http.StatusOK, members)
}

// Leave is DELETE /api/groups/{id}/members/me.
func (h *GroupHandlers) Leave(w http.ResponseWriter, r *http.Request) {
	viewer, ok := currentUser(w, r)
	if !ok {
		return
	}
	id, ok := requireID(w, r, "id", "invalid group id")
	if !ok {
		return
	}

	err := h.Groups.Leave(viewer.ID, id)
	switch {
	case errors.Is(err, services.ErrGroupNotFound), errors.Is(err, services.ErrNotGroupMember):
		httpx.WriteError(w, models.ErrNotFound, "group not found")
	case errors.Is(err, services.ErrCreatorLeave):
		httpx.WriteError(w, models.ErrConflict, "the creator cannot leave their own group")
	case err != nil:
		internal(w, "leave group", err)
	default:
		w.WriteHeader(http.StatusNoContent)
	}
}

// requireMember resolves the group ID and answers a non-member with 404 rather
// than 403, so the response never confirms that a group exists.
func (h *GroupHandlers) requireMember(w http.ResponseWriter, r *http.Request) (models.User, int64, bool) {
	viewer, ok := currentUser(w, r)
	if !ok {
		return models.User{}, 0, false
	}
	id, ok := requireID(w, r, "id", "invalid group id")
	if !ok {
		return models.User{}, 0, false
	}
	member, err := h.Groups.IsMember(viewer.ID, id)
	if err != nil {
		internal(w, "membership check", err)
		return models.User{}, 0, false
	}
	if !member {
		httpx.WriteError(w, models.ErrNotFound, "group not found")
		return models.User{}, 0, false
	}
	return viewer, id, true
}

// notify stores a notification and pushes it live when the recipient is
// online; see sendNotification.
func (h *GroupHandlers) notify(userID int64, notifType string, payload any) {
	sendNotification(h.Notifications, h.Hub, userID, notifType, payload)
}

// Invite is POST /api/groups/{id}/invite. Any member may invite, per the spec.
func (h *GroupHandlers) Invite(w http.ResponseWriter, r *http.Request) {
	viewer, ok := currentUser(w, r)
	if !ok {
		return
	}
	id, ok := requireID(w, r, "id", "invalid group id")
	if !ok {
		return
	}

	var req struct {
		UserID int64 `json:"user_id"`
	}
	if !decodeJSON(w, r, &req) {
		return
	}
	if req.UserID <= 0 {
		httpx.WriteError(w, models.ErrValidation, "user_id is required")
		return
	}

	inviteID, err := h.Groups.Invite(viewer.ID, id, req.UserID)
	if errors.Is(err, services.ErrNotGroupMember) {
		httpx.WriteError(w, models.ErrNotFound, "group not found")
		return
	}
	if errors.Is(err, services.ErrUserNotFound) {
		httpx.WriteError(w, models.ErrNotFound, "user not found")
		return
	}
	if err != nil {
		internal(w, "invite", err)
		return
	}

	// 0 means already a member or already invited: nothing new to notify.
	if inviteID != 0 {
		title, err := h.Groups.Title(id)
		if err != nil {
			internal(w, "group title", err)
			return
		}
		h.notify(req.UserID, "group_invitation", map[string]any{
			"invitation_id": inviteID,
			"group_id":      id,
			"group_title":   title,
			"inviter":       viewer.ToSummary(),
		})
	}
	w.WriteHeader(http.StatusNoContent)
}

// Join is POST /api/groups/{id}/join - a request the creator answers.
func (h *GroupHandlers) Join(w http.ResponseWriter, r *http.Request) {
	viewer, ok := currentUser(w, r)
	if !ok {
		return
	}
	id, ok := requireID(w, r, "id", "invalid group id")
	if !ok {
		return
	}

	requestID, err := h.Groups.RequestJoin(viewer.ID, id)
	if errors.Is(err, services.ErrGroupNotFound) {
		httpx.WriteError(w, models.ErrNotFound, "group not found")
		return
	}
	if err != nil {
		internal(w, "join request", err)
		return
	}

	if requestID != 0 {
		creatorID, err := h.Groups.CreatorID(id)
		if err != nil {
			internal(w, "group creator", err)
			return
		}
		title, err := h.Groups.Title(id)
		if err != nil {
			internal(w, "group title", err)
			return
		}
		h.notify(creatorID, "group_join_request", map[string]any{
			"request_id":  requestID,
			"group_id":    id,
			"group_title": title,
			"requester":   viewer.ToSummary(),
		})
	}

	state, err := h.Groups.ViewerState(viewer.ID, id)
	if err != nil {
		internal(w, "viewer state", err)
		return
	}
	httpx.WriteJSON(w, http.StatusOK, map[string]string{"viewer_state": state})
}

// Invitations is GET /api/me/group-invitations.
func (h *GroupHandlers) Invitations(w http.ResponseWriter, r *http.Request) {
	viewer, ok := currentUser(w, r)
	if !ok {
		return
	}
	invites, err := h.Groups.InvitationsFor(viewer.ID)
	if err != nil {
		internal(w, "invitations", err)
		return
	}
	httpx.WriteJSON(w, http.StatusOK, invites)
}

// Requests is GET /api/groups/{id}/requests, creator only.
func (h *GroupHandlers) Requests(w http.ResponseWriter, r *http.Request) {
	viewer, ok := currentUser(w, r)
	if !ok {
		return
	}
	id, ok := requireID(w, r, "id", "invalid group id")
	if !ok {
		return
	}

	reqs, err := h.Groups.RequestsFor(id, viewer.ID)
	if errors.Is(err, services.ErrGroupNotFound) {
		httpx.WriteError(w, models.ErrNotFound, "group not found")
		return
	}
	if err != nil {
		internal(w, "join requests", err)
		return
	}
	httpx.WriteJSON(w, http.StatusOK, reqs)
}

// AcceptInvitation is POST /api/group-invitations/{id}/accept.
func (h *GroupHandlers) AcceptInvitation(w http.ResponseWriter, r *http.Request) {
	h.respond(w, r, "invalid invitation id", "invitation not found", true, true)
}

// DeclineInvitation is POST /api/group-invitations/{id}/decline.
func (h *GroupHandlers) DeclineInvitation(w http.ResponseWriter, r *http.Request) {
	h.respond(w, r, "invalid invitation id", "invitation not found", true, false)
}

// AcceptRequest is POST /api/group-requests/{id}/accept.
func (h *GroupHandlers) AcceptRequest(w http.ResponseWriter, r *http.Request) {
	h.respond(w, r, "invalid request id", "join request not found", false, true)
}

// RejectRequest is POST /api/group-requests/{id}/reject.
func (h *GroupHandlers) RejectRequest(w http.ResponseWriter, r *http.Request) {
	h.respond(w, r, "invalid request id", "join request not found", false, false)
}

// respond answers an invitation or a join request. Both service calls scope
// the update to the acting user, so someone else's row is simply not found.
func (h *GroupHandlers) respond(w http.ResponseWriter, r *http.Request, badID, notFound string, isInvite, accept bool) {
	viewer, ok := currentUser(w, r)
	if !ok {
		return
	}
	id, ok := requireID(w, r, "id", badID)
	if !ok {
		return
	}

	var err error
	if isInvite {
		_, err = h.Groups.RespondInvitation(id, viewer.ID, accept)
	} else {
		_, err = h.Groups.RespondRequest(id, viewer.ID, accept)
	}
	if errors.Is(err, services.ErrInviteNotFound) {
		httpx.WriteError(w, models.ErrNotFound, notFound)
		return
	}

	notifType, refKey := "group_join_request", "request_id"
	if isInvite {
		notifType, refKey = "group_invitation", "invitation_id"
	}

	// They joined by the other road (an invite and a join request can both
	// be open). The notification is stale, so it goes from the store, but it
	// is not pushed away: the one on screen stays to show this error.
	if errors.Is(err, services.ErrAlreadyMember) {
		if _, err := h.Notifications.DeleteByRef(viewer.ID, notifType, refKey, id); err != nil {
			log.Printf("clear %s notification: %v", notifType, err)
		}
		msg := "This user is already in the group."
		if isInvite {
			msg = "You are already in this group."
		}
		httpx.WriteError(w, models.ErrConflict, msg)
		return
	}
	if err != nil {
		internal(w, "membership response", err)
		return
	}

	// Answered, so its notification has nothing left to ask. Clear it here,
	// wherever it was answered from, and in the viewer's other open tabs.
	if ids, err := h.Notifications.DeleteByRef(viewer.ID, notifType, refKey, id); err != nil {
		log.Printf("clear %s notification: %v", notifType, err)
	} else {
		pushNotificationsUpdate(h.Hub, viewer.ID, "delete", ids)
	}
	w.WriteHeader(http.StatusNoContent)
}
