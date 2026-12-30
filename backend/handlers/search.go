package handlers

import (
	"net/http"

	"social-network/backend/httpx"
	"social-network/backend/models"
	"social-network/backend/services"
)

// SearchHandlers serves the top bar's search box: one query, three kinds of
// result.
type SearchHandlers struct {
	Users  *services.UserService
	Groups *services.GroupService
	Posts  *services.PostService
}

type searchResponse struct {
	Users  []models.UserSearchResult `json:"users"`
	Groups []models.Group            `json:"groups"`
	Posts  []models.Post             `json:"posts"`
}

// Search is GET /api/search?q=&limit=. The limit is per kind (5 by default,
// 20 at most). Posts go through the same visibility rule as the feed, so
// nothing shows up here that the viewer could not open.
func (h *SearchHandlers) Search(w http.ResponseWriter, r *http.Request) {
	viewer, ok := currentUser(w, r)
	if !ok {
		return
	}
	q, ok := trimmed(r.URL.Query().Get("q"), 100)
	if !ok {
		httpx.WriteJSON(w, http.StatusOK, searchResponse{
			Users: []models.UserSearchResult{}, Groups: []models.Group{}, Posts: []models.Post{},
		})
		return
	}
	limit := queryInt(r, "limit", 5)
	if limit < 1 || limit > 20 {
		limit = 5
	}

	users, err := h.Users.Search(viewer.ID, q, limit)
	if err != nil {
		internal(w, "search users", err)
		return
	}
	groups, err := h.Groups.Search(viewer.ID, q, limit)
	if err != nil {
		internal(w, "search groups", err)
		return
	}
	posts, err := h.Posts.Search(viewer.ID, q, limit)
	if err != nil {
		internal(w, "search posts", err)
		return
	}
	httpx.WriteJSON(w, http.StatusOK, searchResponse{Users: users, Groups: groups, Posts: posts})
}
