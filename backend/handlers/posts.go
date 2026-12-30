// Phase 2 (Person 1: posts, comments)

package handlers

import (
	"errors"
	"log"
	"net/http"
	"strings"

	"social-network/backend/httpx"
	"social-network/backend/models"
	"social-network/backend/services"
	"social-network/backend/websocket"
)

// maxPostRunes caps one post's text. The composer's character counter shows
// the same number, so the client and the server agree on the limit.
const maxPostRunes = 500

// maxTitleRunes caps a post's title, the headline above its text.
const maxTitleRunes = 150

// PostHandlers serves the feed, single posts, group posts, and comments.
type PostHandlers struct {
	Posts    *services.PostService
	Comments *services.CommentService
	// Phase 2 (Person 2: group membership gate) — the single-object check.
	Groups *services.GroupService
	// Clears a deleted post's images from disk.
	Uploads *services.UploadService
	// Tell a post's author about likes and dislikes. Nil Notifications turns
	// those notifications off; nil Hub only skips the live push.
	Notifications *services.NotificationService
	Hub           *websocket.Hub
}

type createPostRequest struct {
	Title          string  `json:"title"`
	Content        string  `json:"content"`
	ImagePath      *string `json:"image_path"`
	Privacy        string  `json:"privacy"`
	Category       string  `json:"category"`
	GroupID        *int64  `json:"group_id"`
	AllowedUserIDs []int64 `json:"allowed_user_ids"`
}

// Create is POST /api/posts. A group post carries group_id and is gated on
// membership; a normal post carries privacy instead.
func (h *PostHandlers) Create(w http.ResponseWriter, r *http.Request) {
	viewer, ok := currentUser(w, r)
	if !ok {
		return
	}

	var req createPostRequest
	if !decodeJSON(w, r, &req) {
		return
	}

	// A title is required, Reddit style; the description under it is not.
	// 500 matches the composer's character counter in the feed design; the
	// card layout is built around short posts.
	title, ok := trimmed(req.Title, maxTitleRunes)
	if !ok {
		httpx.WriteError(w, models.ErrValidation, "title is required and must be under 150 characters")
		return
	}
	content := strings.TrimSpace(req.Content)
	if len([]rune(content)) > maxPostRunes {
		httpx.WriteError(w, models.ErrValidation, "description must be under 500 characters")
		return
	}
	if !validUploadPath(req.ImagePath) {
		httpx.WriteError(w, models.ErrValidation, "invalid image_path")
		return
	}
	if req.Privacy == "" {
		req.Privacy = models.PrivacyPublic
	}

	if req.GroupID != nil {
		member, err := h.Groups.IsMember(viewer.ID, *req.GroupID)
		if err != nil {
			internal(w, "membership check", err)
			return
		}
		// Not a member: the group is reported as missing, so posting is not a
		// way to discover which group IDs exist.
		if !member {
			httpx.WriteError(w, models.ErrNotFound, "group not found")
			return
		}
		// Membership already decides who sees a group post.
		req.Privacy = models.PrivacyPublic
		req.AllowedUserIDs = nil
	}

	if len(req.AllowedUserIDs) > 200 {
		httpx.WriteError(w, models.ErrValidation, "too many allowed users")
		return
	}

	id, err := h.Posts.Create(services.NewPost{
		AuthorID:       viewer.ID,
		GroupID:        req.GroupID,
		Title:          title,
		Content:        content,
		ImagePath:      req.ImagePath,
		Privacy:        req.Privacy,
		Category:       req.Category,
		AllowedUserIDs: req.AllowedUserIDs,
	})
	if errors.Is(err, services.ErrBadPrivacy) {
		httpx.WriteError(w, models.ErrValidation, "privacy must be public, almost_private, friends or private")
		return
	}
	if errors.Is(err, services.ErrUploadInUse) {
		httpx.WriteError(w, models.ErrValidation, "that image is not available — upload it again")
		return
	}
	if err != nil {
		internal(w, "create post", err)
		return
	}

	post, err := h.Posts.GetByID(viewer.ID, id)
	if err != nil {
		internal(w, "reload post", err)
		return
	}
	httpx.WriteJSON(w, http.StatusCreated, post)
}

// Feed is GET /api/posts — non-group posts the viewer may see, optionally
// narrowed with ?category=.
func (h *PostHandlers) Feed(w http.ResponseWriter, r *http.Request) {
	viewer, ok := currentUser(w, r)
	if !ok {
		return
	}
	page, err := h.Posts.List(viewer.ID, nil, queryInt64(r, "before"), queryInt(r, "limit", 50),
		r.URL.Query().Get("category"))
	if err != nil {
		internal(w, "feed", err)
		return
	}
	httpx.WriteJSON(w, http.StatusOK, page)
}

// GroupPosts is GET /api/groups/{id}/posts. Person 1 owns this handler even
// though the path sits in the group namespace: it is a posts query with a
// group filter, and the filter is VisibleGroupPostsSQL inside the query.
func (h *PostHandlers) GroupPosts(w http.ResponseWriter, r *http.Request) {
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

	page, err := h.Posts.List(viewer.ID, &groupID, queryInt64(r, "before"), queryInt(r, "limit", 50), "")
	if err != nil {
		internal(w, "group posts", err)
		return
	}
	httpx.WriteJSON(w, http.StatusOK, page)
}

// Delete is DELETE /api/posts/{id}. Only the author may delete a post; for
// anyone else it is simply not found.
func (h *PostHandlers) Delete(w http.ResponseWriter, r *http.Request) {
	viewer, ok := currentUser(w, r)
	if !ok {
		return
	}
	id, ok := requireID(w, r, "id", "invalid post id")
	if !ok {
		return
	}

	images, err := h.Posts.Delete(viewer.ID, id)
	if errors.Is(err, services.ErrPostNotFound) {
		httpx.WriteError(w, models.ErrNotFound, "post not found")
		return
	}
	if err != nil {
		internal(w, "delete post", err)
		return
	}
	// The post is already gone; a file that will not delete is only clutter,
	// so it is logged rather than failing the request.
	for _, path := range images {
		if err := h.Uploads.Remove(path); err != nil {
			log.Printf("delete post %d: remove %s: %v", id, path, err)
		}
	}
	w.WriteHeader(http.StatusNoContent)
}

// Vote is POST /api/posts/{id}/vote, with {"value": 1 | -1 | 0} -- up, down,
// or taking the vote back. It answers with the whole post so the caller can
// replace its copy and show the score everyone else will see, rather than the
// one it guessed locally.
func (h *PostHandlers) Vote(w http.ResponseWriter, r *http.Request) {
	viewer, ok := currentUser(w, r)
	if !ok {
		return
	}
	id, ok := requireID(w, r, "id", "invalid post id")
	if !ok {
		return
	}

	var req struct {
		Value int `json:"value"`
	}
	if !decodeJSON(w, r, &req) {
		return
	}
	if req.Value != 1 && req.Value != -1 && req.Value != 0 {
		httpx.WriteError(w, models.ErrValidation, "value must be 1, -1 or 0")
		return
	}

	// Loaded through the visibility query first: voting is a write, and a post
	// the viewer may not see must answer 404 here exactly as it does for a
	// read, so votes cannot be used to find out which post ids exist.
	target, err := h.Posts.GetByID(viewer.ID, id)
	if err != nil {
		if errors.Is(err, services.ErrPostNotFound) {
			httpx.WriteError(w, models.ErrNotFound, "post not found")
			return
		}
		internal(w, "load post for vote", err)
		return
	}

	changed, err := h.Posts.SetVote(viewer.ID, id, req.Value)
	if err != nil {
		internal(w, "vote", err)
		return
	}
	// A vote that changed nothing (the same arrow again, a retried request)
	// must not notify a second time.
	if changed {
		h.notifyVote(target, viewer, req.Value)
	}

	post, err := h.Posts.GetByID(viewer.ID, id)
	if err != nil {
		internal(w, "reload voted post", err)
		return
	}
	httpx.WriteJSON(w, http.StatusOK, post)
}

// Notification types for a vote on someone's post.
const (
	postLikedType    = "post_liked"
	postDislikedType = "post_disliked"
)

// notifyVote keeps the author's notifications in step with one person's vote
// on their post: at most one card per voter per post, saying what the vote is
// now. Flipping a like to a dislike replaces the card, and taking the vote back
// removes it. Voting on your own post never notifies you. Best-effort: the
// vote is already saved, so a failure here is logged, not returned.
func (h *PostHandlers) notifyVote(post models.Post, voter models.User, value int) {
	authorID := post.Author.ID
	if h.Notifications == nil || authorID == voter.ID {
		return
	}

	ids, err := h.Notifications.DeletePostVote(authorID, voter.ID, post.ID)
	if err != nil {
		// Creating a card now could leave two for one vote; skip it instead.
		log.Printf("clear vote notifications: %v", err)
		return
	}
	pushNotificationsUpdate(h.Hub, authorID, "delete", ids)

	var notifType string
	switch value {
	case 1:
		notifType = postLikedType
	case -1:
		notifType = postDislikedType
	default:
		return // vote taken back: the card is gone and nothing replaces it
	}
	sendNotification(h.Notifications, h.Hub, authorID, notifType, map[string]any{
		"post_id":    post.ID,
		"post_title": post.Title,
		"voter":      voter.ToSummary(),
	})
}

// Get is GET /api/posts/{id}.
func (h *PostHandlers) Get(w http.ResponseWriter, r *http.Request) {
	viewer, ok := currentUser(w, r)
	if !ok {
		return
	}
	id, ok := requireID(w, r, "id", "invalid post id")
	if !ok {
		return
	}

	post, err := h.Posts.GetByID(viewer.ID, id)
	if errors.Is(err, services.ErrPostNotFound) {
		httpx.WriteError(w, models.ErrNotFound, "post not found")
		return
	}
	if err != nil {
		internal(w, "get post", err)
		return
	}
	httpx.WriteJSON(w, http.StatusOK, post)
}
