// Phase 2 (Person 1: comments)

package handlers

import (
	"errors"
	"log"
	"net/http"

	"social-network/backend/httpx"
	"social-network/backend/models"
	"social-network/backend/services"
)

// postCommentedType tells an author someone commented on their post.
const postCommentedType = "post_commented"

// DeleteComment is DELETE /api/comments/{id}. Only the comment's author may
// delete it; for anyone else it is simply not found.
func (h *PostHandlers) DeleteComment(w http.ResponseWriter, r *http.Request) {
	viewer, ok := currentUser(w, r)
	if !ok {
		return
	}
	id, ok := requireID(w, r, "id", "invalid comment id")
	if !ok {
		return
	}

	imagePath, err := h.Comments.Delete(viewer.ID, id)
	if errors.Is(err, services.ErrCommentNotFound) {
		httpx.WriteError(w, models.ErrNotFound, "comment not found")
		return
	}
	if err != nil {
		internal(w, "delete comment", err)
		return
	}
	// A deleted comment takes its notification with it, from the post
	// author's bell and their open tabs.
	if h.Notifications != nil {
		if ownerID, ids, err := h.Notifications.DeletePostComment(id); err != nil {
			log.Printf("clear comment notification: %v", err)
		} else {
			pushNotificationsUpdate(h.Hub, ownerID, "delete", ids)
		}
	}
	// The comment is already gone; a file that will not delete is only clutter.
	if imagePath != nil && *imagePath != "" {
		if err := h.Uploads.Remove(*imagePath); err != nil {
			log.Printf("delete comment %d: remove %s: %v", id, *imagePath, err)
		}
	}
	w.WriteHeader(http.StatusNoContent)
}

// ListComments is GET /api/posts/{id}/comments.
func (h *PostHandlers) ListComments(w http.ResponseWriter, r *http.Request) {
	viewer, ok := currentUser(w, r)
	if !ok {
		return
	}
	postID, ok := requireID(w, r, "id", "invalid post id")
	if !ok {
		return
	}

	// Loading the post through the visibility query is the authorization
	// check: a post the viewer cannot see is not found, so its comments are
	// unreachable without a second rule to keep in sync.
	if _, err := h.Posts.GetByID(viewer.ID, postID); err != nil {
		if errors.Is(err, services.ErrPostNotFound) {
			httpx.WriteError(w, models.ErrNotFound, "post not found")
			return
		}
		internal(w, "comment post lookup", err)
		return
	}

	comments, err := h.Comments.ListForPost(postID)
	if err != nil {
		internal(w, "list comments", err)
		return
	}
	httpx.WriteJSON(w, http.StatusOK, comments)
}

// CreateComment is POST /api/posts/{id}/comments.
func (h *PostHandlers) CreateComment(w http.ResponseWriter, r *http.Request) {
	viewer, ok := currentUser(w, r)
	if !ok {
		return
	}
	postID, ok := requireID(w, r, "id", "invalid post id")
	if !ok {
		return
	}

	var req struct {
		Content   string  `json:"content"`
		ImagePath *string `json:"image_path"`
	}
	if !decodeJSON(w, r, &req) {
		return
	}
	content, ok := trimmed(req.Content, 2000)
	if !ok {
		httpx.WriteError(w, models.ErrValidation, "content is required and must be under 2000 characters")
		return
	}
	if !validUploadPath(req.ImagePath) {
		httpx.WriteError(w, models.ErrValidation, "invalid image_path")
		return
	}

	post, err := h.Posts.GetByID(viewer.ID, postID)
	if err != nil {
		if errors.Is(err, services.ErrPostNotFound) {
			httpx.WriteError(w, models.ErrNotFound, "post not found")
			return
		}
		internal(w, "comment post lookup", err)
		return
	}

	id, createdAt, err := h.Comments.Create(postID, viewer.ID, content, req.ImagePath)
	if errors.Is(err, services.ErrUploadInUse) {
		httpx.WriteError(w, models.ErrValidation, "that image is not available — upload it again")
		return
	}
	if err != nil {
		internal(w, "create comment", err)
		return
	}

	// Tell the post's author, unless they are commenting on their own post.
	// Best-effort, like a vote's: the comment is already saved.
	if h.Notifications != nil && post.Author.ID != viewer.ID {
		sendNotification(h.Notifications, h.Hub, post.Author.ID, postCommentedType, map[string]any{
			"post_id":    post.ID,
			"post_title": post.Title,
			"comment_id": id,
			"commenter":  viewer.ToSummary(),
		})
	}

	httpx.WriteJSON(w, http.StatusCreated, models.Comment{
		ID: id, PostID: postID, Author: viewer.ToSummary(), Content: content,
		ImagePath: req.ImagePath, CreatedAt: createdAt,
	})
}
