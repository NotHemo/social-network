// Phase 2 (Person 1: profiles, followers)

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

// UserHandlers serves profiles, the follow graph, and follow requests.
type UserHandlers struct {
	Users         *services.UserService
	Profiles      *services.ProfileService
	Follows       *services.FollowService
	Notifications *services.NotificationService
	Hub           *websocket.Hub
}

// Search is GET /api/users?q=. Used to find someone to message or invite to
// a group. An empty query returns an empty list rather than everyone.
func (h *UserHandlers) Search(w http.ResponseWriter, r *http.Request) {
	viewer, ok := currentUser(w, r)
	if !ok {
		return
	}
	q, ok := trimmed(r.URL.Query().Get("q"), 100)
	if !ok {
		httpx.WriteJSON(w, http.StatusOK, []models.UserSearchResult{})
		return
	}
	results, err := h.Users.Search(viewer.ID, q, queryInt(r, "limit", 20))
	if err != nil {
		internal(w, "search users", err)
		return
	}
	httpx.WriteJSON(w, http.StatusOK, results)
}

// Profile is GET /api/users/{id}. A private profile still returns its summary
// so it can be found and followed; the private block stays nil until the
// viewer is the owner or an accepted follower.
func (h *UserHandlers) Profile(w http.ResponseWriter, r *http.Request) {
	viewer, ok := currentUser(w, r)
	if !ok {
		return
	}
	id, ok := requireID(w, r, "id", "invalid user id")
	if !ok {
		return
	}

	target, err := h.Profiles.GetUser(id)
	if errors.Is(err, services.ErrUserNotFound) {
		httpx.WriteError(w, models.ErrNotFound, "user not found")
		return
	}
	if err != nil {
		internal(w, "profile lookup", err)
		return
	}

	state, err := h.viewerState(viewer.ID, target.ID)
	if err != nil {
		internal(w, "viewer state", err)
		return
	}
	profile := models.Profile{
		UserSummary: target.ToSummary(),
		IsPublic:    target.IsPublic,
		ViewerState: state,
	}
	if state != models.ViewerSelf {
		profile.FollowsYou, err = h.Follows.IsFollowing(target.ID, viewer.ID)
		if err != nil {
			internal(w, "follows you", err)
			return
		}
	}

	// The visibility rule, in one place: owner, public profile, or follower.
	// The counts belong inside it too — the lists behind them are already
	// refused to this viewer, and sending the totals anyway would tell a
	// stranger how many followers a sealed profile has.
	if state == models.ViewerSelf || target.IsPublic || state == models.ViewerFollowing {
		followers, following, err := h.Follows.Counts(target.ID)
		if err != nil {
			internal(w, "follow counts", err)
			return
		}
		profile.FollowerCount = followers
		profile.FollowingCount = following

		dob := target.DateOfBirth
		profile.DateOfBirth = &dob
		profile.AboutMe = target.AboutMe
	}
	// An email address is shown only to its owner, even on a public profile,
	// so the API never hands it to anyone else.
	if state == models.ViewerSelf {
		profile.Email = &target.Email
	}

	httpx.WriteJSON(w, http.StatusOK, profile)
}

// UpdateProfile is PATCH /api/users/{id}, self only. The public/private
// toggle lives here.
func (h *UserHandlers) UpdateProfile(w http.ResponseWriter, r *http.Request) {
	viewer, ok := currentUser(w, r)
	if !ok {
		return
	}
	id, ok := requireID(w, r, "id", "invalid user id")
	if !ok {
		return
	}
	if id != viewer.ID {
		httpx.WriteError(w, models.ErrForbidden, "you can only edit your own profile")
		return
	}

	var req struct {
		IsPublic   *bool   `json:"is_public"`
		Nickname   *string `json:"nickname"`
		AboutMe    *string `json:"about_me"`
		AvatarPath *string `json:"avatar_path"`
	}
	if !decodeJSON(w, r, &req) {
		return
	}

	nickname, ok := optionalText(req.Nickname, 50)
	if !ok {
		httpx.WriteError(w, models.ErrValidation, "nickname is too long")
		return
	}
	aboutMe, ok := optionalText(req.AboutMe, 1000)
	if !ok {
		httpx.WriteError(w, models.ErrValidation, "about_me is too long")
		return
	}
	if !validUploadPath(req.AvatarPath) {
		httpx.WriteError(w, models.ErrValidation, "invalid avatar_path")
		return
	}

	if err := h.Profiles.Update(viewer.ID, services.ProfileUpdate{
		IsPublic: req.IsPublic, Nickname: nickname, AboutMe: aboutMe, AvatarPath: req.AvatarPath,
	}); err != nil {
		internal(w, "profile update", err)
		return
	}

	updated, err := h.Profiles.GetUser(viewer.ID)
	if err != nil {
		internal(w, "profile reload", err)
		return
	}
	// The usual current-user shape, plus about_me as stored (trimmed), so the
	// profile page can show the edit without reloading.
	httpx.WriteJSON(w, http.StatusOK, struct {
		models.CurrentUser
		AboutMe *string `json:"about_me"`
	}{updated.ToCurrentUser(), updated.AboutMe})
}

// Follow is POST /api/users/{id}/follow. A public target is followed straight
// away; a private one gets a request plus a notification.
func (h *UserHandlers) Follow(w http.ResponseWriter, r *http.Request) {
	viewer, ok := currentUser(w, r)
	if !ok {
		return
	}
	id, ok := requireID(w, r, "id", "invalid user id")
	if !ok {
		return
	}

	outcome, requestID, newFollow, err := h.Follows.Follow(viewer.ID, id)
	switch {
	case errors.Is(err, services.ErrFollowSelf):
		httpx.WriteError(w, models.ErrValidation, "you cannot follow yourself")
		return
	case errors.Is(err, services.ErrUserNotFound):
		httpx.WriteError(w, models.ErrNotFound, "user not found")
		return
	case err != nil:
		internal(w, "follow", err)
		return
	}

	if outcome == services.FollowRequested && requestID != 0 {
		// Replace rather than add: a re-request (or a repeat click while one is
		// pending) would otherwise stack another identical card on the target.
		h.clearFollowRequestNotifs(id, viewer.ID)
		h.notify(id, "follow_request", map[string]any{
			"request_id": requestID,
			"requester":  viewer.ToSummary(),
		})
	}

	if outcome == services.FollowAccepted {
		// Covers the account that was private when the request was filed and
		// public by the time it was clicked again: the request is settled in
		// the database, so its notification must not survive it.
		h.clearFollowRequestNotifs(id, viewer.ID)
		h.refreshPresence(viewer.ID, id)
	}

	// Only the call that created the follow tells the target. A repeat (double
	// click, retry, second tab) finds the follow already there and stays quiet.
	if newFollow {
		h.notifyNewFollower(id, viewer)
	}
	httpx.WriteJSON(w, http.StatusOK, map[string]string{"viewer_state": outcome})
}

// newFollowerType is the notification a user gets when someone follows them
// directly. A private account's follows go through follow_request and
// follow_accepted instead.
const newFollowerType = "new_follower"

// notifyNewFollower tells targetID that follower now follows them, replacing
// any earlier card from the same person, so following, unfollowing and
// following again leaves one notification rather than a stack.
func (h *UserHandlers) notifyNewFollower(targetID int64, follower models.User) {
	h.clearNewFollowerNotifs(targetID, follower.ID)
	h.notify(targetID, newFollowerType, map[string]any{"follower": follower.ToSummary()})
}

// clearNewFollowerNotifs removes targetID's new_follower cards from
// followerID and tells targetID's open tabs. Best-effort, like
// clearFollowRequestNotifs.
func (h *UserHandlers) clearNewFollowerNotifs(targetID, followerID int64) {
	ids, err := h.Notifications.DeleteByRef(targetID, newFollowerType, "follower.id", followerID)
	if err != nil {
		log.Printf("clear new_follower notifications: %v", err)
		return
	}
	pushNotificationsUpdate(h.Hub, targetID, "delete", ids)
}

// refreshPresence re-sends two users' online status to each other after a
// follow change, which can open or close whether they may see it.
func (h *UserHandlers) refreshPresence(a, b int64) {
	if h.Hub != nil {
		h.Hub.RefreshPresence(a, b)
	}
}

// Unfollow is DELETE /api/users/{id}/follow. It also withdraws a pending
// request, so one button covers both states.
// RemoveFollower is DELETE /api/users/{id}/follower: that user stops
// following the viewer. Like Unfollow it is idempotent.
func (h *UserHandlers) RemoveFollower(w http.ResponseWriter, r *http.Request) {
	viewer, ok := currentUser(w, r)
	if !ok {
		return
	}
	id, ok := requireID(w, r, "id", "invalid user id")
	if !ok {
		return
	}
	if id == viewer.ID {
		httpx.WriteError(w, models.ErrValidation, "invalid user id")
		return
	}
	if err := h.Follows.RemoveFollower(viewer.ID, id); err != nil {
		internal(w, "remove follower", err)
		return
	}
	h.refreshPresence(viewer.ID, id)
	w.WriteHeader(http.StatusNoContent)
}

func (h *UserHandlers) Unfollow(w http.ResponseWriter, r *http.Request) {
	viewer, ok := currentUser(w, r)
	if !ok {
		return
	}
	id, ok := requireID(w, r, "id", "invalid user id")
	if !ok {
		return
	}
	if err := h.Follows.Unfollow(viewer.ID, id); err != nil {
		internal(w, "unfollow", err)
		return
	}
	// Unfollow also withdraws a pending request; take its card with it, and
	// the "started following you" card, which is no longer true.
	h.clearFollowRequestNotifs(id, viewer.ID)
	h.clearNewFollowerNotifs(id, viewer.ID)
	h.refreshPresence(viewer.ID, id)
	w.WriteHeader(http.StatusNoContent)
}

// Posts is GET /api/users/{id}/posts a user's own posts for their profile
// activity section. Gated the same way the profile's private block is: owner,
// public profile, or an accepted follower. A blocked profile returns an empty
// list rather than 404, matching how GET /api/users/{id} treats the private
// block (nulled out, not hidden behind a 404).
func (h *UserHandlers) Posts(w http.ResponseWriter, r *http.Request) {
	viewer, ok := currentUser(w, r)
	if !ok {
		return
	}
	id, ok := requireID(w, r, "id", "invalid user id")
	if !ok {
		return
	}

	target, err := h.Profiles.GetUser(id)
	if errors.Is(err, services.ErrUserNotFound) {
		httpx.WriteError(w, models.ErrNotFound, "user not found")
		return
	}
	if err != nil {
		internal(w, "user lookup", err)
		return
	}

	state, err := h.viewerState(viewer.ID, target.ID)
	if err != nil {
		internal(w, "viewer state", err)
		return
	}
	if state != models.ViewerSelf && state != models.ViewerFollowing && !target.IsPublic {
		httpx.WriteJSON(w, http.StatusOK, []models.Post{})
		return
	}

	posts, err := h.Profiles.PostsByAuthor(viewer.ID, target.ID, queryInt64(r, "before"), queryInt(r, "limit", 50))
	if err != nil {
		internal(w, "profile posts", err)
		return
	}
	httpx.WriteJSON(w, http.StatusOK, posts)
}

// Followers is GET /api/users/{id}/followers.
func (h *UserHandlers) Followers(w http.ResponseWriter, r *http.Request) {
	h.listGraph(w, r, h.Follows.ListFollowers)
}

// Following is GET /api/users/{id}/following.
func (h *UserHandlers) Following(w http.ResponseWriter, r *http.Request) {
	h.listGraph(w, r, h.Follows.ListFollowing)
}

func (h *UserHandlers) listGraph(w http.ResponseWriter, r *http.Request, list func(int64) ([]models.UserSummary, error)) {
	viewer, ok := currentUser(w, r)
	if !ok {
		return
	}
	id, ok := requireID(w, r, "id", "invalid user id")
	if !ok {
		return
	}

	target, err := h.Profiles.GetUser(id)
	if errors.Is(err, services.ErrUserNotFound) {
		httpx.WriteError(w, models.ErrNotFound, "user not found")
		return
	}
	if err != nil {
		internal(w, "user lookup", err)
		return
	}

	state, err := h.viewerState(viewer.ID, target.ID)
	if err != nil {
		internal(w, "viewer state", err)
		return
	}
	// A private profile's graph belongs to the private block. 404 rather than
	// 403 so the response says nothing about who follows whom.
	if !target.IsPublic && state != models.ViewerSelf && state != models.ViewerFollowing {
		httpx.WriteError(w, models.ErrNotFound, "user not found")
		return
	}

	users, err := list(target.ID)
	if err != nil {
		internal(w, "follow graph", err)
		return
	}
	httpx.WriteJSON(w, http.StatusOK, users)
}

// FollowRequests is GET /api/me/follow-requests.
func (h *UserHandlers) FollowRequests(w http.ResponseWriter, r *http.Request) {
	viewer, ok := currentUser(w, r)
	if !ok {
		return
	}
	reqs, err := h.Follows.PendingRequests(viewer.ID)
	if err != nil {
		internal(w, "follow requests", err)
		return
	}
	httpx.WriteJSON(w, http.StatusOK, reqs)
}

// AcceptFollowRequest is POST /api/follow-requests/{id}/accept.
func (h *UserHandlers) AcceptFollowRequest(w http.ResponseWriter, r *http.Request) {
	h.respondToRequest(w, r, true)
}

// DeclineFollowRequest is POST /api/follow-requests/{id}/decline.
func (h *UserHandlers) DeclineFollowRequest(w http.ResponseWriter, r *http.Request) {
	h.respondToRequest(w, r, false)
}

func (h *UserHandlers) respondToRequest(w http.ResponseWriter, r *http.Request, accept bool) {
	viewer, ok := currentUser(w, r)
	if !ok {
		return
	}
	id, ok := requireID(w, r, "id", "invalid request id")
	if !ok {
		return
	}

	// Respond scopes the update to this user, so someone else's request comes
	// back as not found rather than forbidden.
	requesterID, err := h.Follows.Respond(id, viewer.ID, accept)
	if err != nil {
		if errors.Is(err, services.ErrRequestNotFound) {
			httpx.WriteError(w, models.ErrNotFound, "follow request not found")
			return
		}
		internal(w, "follow request response", err)
		return
	}
	h.clearFollowRequestNotifs(viewer.ID, requesterID)

	// Tell the requester straight away, so a profile they are looking at
	// unlocks (or their button resets) without a refresh. An acceptance also
	// leaves a notification; a decline stays silent.
	state := models.ViewerNone
	if accept {
		state = models.ViewerFollowing
		h.notify(requesterID, "follow_accepted", map[string]any{"user": viewer.ToSummary()})
	}
	h.sendFollowUpdate(requesterID, viewer.ID, state)
	if accept {
		h.refreshPresence(viewer.ID, requesterID)
	}
	w.WriteHeader(http.StatusNoContent)
}

// sendFollowUpdate tells userID, live, that their follow state towards
// targetID is now state. Best-effort: a reload shows the same thing.
func (h *UserHandlers) sendFollowUpdate(userID, targetID int64, state string) {
	if h.Hub == nil {
		return
	}
	env, err := websocket.NewEnvelope(websocket.TypeFollowUpdate, map[string]any{
		"user_id": targetID, "viewer_state": state,
	})
	if err != nil {
		log.Printf("follow update: envelope: %v", err)
		return
	}
	if err := h.Hub.SendToUser(userID, env); err != nil {
		log.Printf("follow update: send: %v", err)
	}
}

// clearFollowRequestNotifs is best-effort: the follow state is already
// committed by the time it runs, and a leftover card is harmless (acting on
// it 404s, and the bell clears it). The target's open tabs are told which
// cards went, so a request answered on one device, or withdrawn, disappears
// from the others too.
func (h *UserHandlers) clearFollowRequestNotifs(targetID, requesterID int64) {
	ids, err := h.Notifications.DeleteFollowRequest(targetID, requesterID)
	if err != nil {
		log.Printf("clear follow_request notifications: %v", err)
		return
	}
	pushNotificationsUpdate(h.Hub, targetID, "delete", ids)
}

func (h *UserHandlers) viewerState(viewerID, targetID int64) (string, error) {
	if viewerID == targetID {
		return models.ViewerSelf, nil
	}
	following, err := h.Follows.IsFollowing(viewerID, targetID)
	if err != nil {
		return "", err
	}
	if following {
		return models.ViewerFollowing, nil
	}
	pending, err := h.Follows.HasPendingRequest(viewerID, targetID)
	if err != nil {
		return "", err
	}
	if pending {
		return models.ViewerRequested, nil
	}
	return models.ViewerNone, nil
}

// notify stores the notification and pushes it live if the recipient has a
// socket open; see sendNotification.
func (h *UserHandlers) notify(userID int64, notifType string, payload any) {
	sendNotification(h.Notifications, h.Hub, userID, notifType, payload)
}

// --- settings -------------------------------------------------------------

// settingsResponse is the wire shape of /api/me/settings. Only the
// preferences the server has to enforce live here; the theme and the live
// pop-ups are the browser's own business.
type settingsResponse struct {
	MessagePrivacy string `json:"message_privacy"`
	ReadReceipts   bool   `json:"read_receipts"`
}

// settings reads both server-side preferences at once.
func (h *UserHandlers) settings(userID int64) (settingsResponse, error) {
	privacy, err := h.Users.MessagePrivacy(userID)
	if err != nil {
		return settingsResponse{}, err
	}
	receipts, err := h.Users.ReadReceipts(userID)
	if err != nil {
		return settingsResponse{}, err
	}
	return settingsResponse{MessagePrivacy: privacy, ReadReceipts: receipts}, nil
}

// Settings is GET /api/me/settings.
func (h *UserHandlers) Settings(w http.ResponseWriter, r *http.Request) {
	viewer, ok := currentUser(w, r)
	if !ok {
		return
	}
	out, err := h.settings(viewer.ID)
	if err != nil {
		internal(w, "read settings", err)
		return
	}
	httpx.WriteJSON(w, http.StatusOK, out)
}

// UpdateSettings is PATCH /api/me/settings. Every field is optional; what is
// sent is changed, and the whole settings object comes back.
func (h *UserHandlers) UpdateSettings(w http.ResponseWriter, r *http.Request) {
	viewer, ok := currentUser(w, r)
	if !ok {
		return
	}
	var req struct {
		MessagePrivacy *string `json:"message_privacy"`
		ReadReceipts   *bool   `json:"read_receipts"`
	}
	if !decodeJSON(w, r, &req) {
		return
	}
	if req.MessagePrivacy != nil {
		if !services.ValidMessagePrivacy(*req.MessagePrivacy) {
			httpx.WriteError(w, models.ErrValidation,
				`message_privacy must be "open", "connected", "followers" or "friends"`)
			return
		}
		if err := h.Users.SetMessagePrivacy(viewer.ID, *req.MessagePrivacy); err != nil {
			internal(w, "save settings", err)
			return
		}
	}

	if req.ReadReceipts != nil {
		if err := h.Users.SetReadReceipts(viewer.ID, *req.ReadReceipts); err != nil {
			internal(w, "save settings", err)
			return
		}
	}

	out, err := h.settings(viewer.ID)
	if err != nil {
		internal(w, "read settings", err)
		return
	}
	httpx.WriteJSON(w, http.StatusOK, out)
}
