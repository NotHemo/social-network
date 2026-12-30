// Phase 2 (Person 1: profiles, followers, posts, comments)

package models

import "time"

// UserSummary is the embedded user shape for every payload that references a
// user. Reduced from User: no email, no is_public, never a password hash.
type UserSummary struct {
	ID         int64   `json:"id"`
	FirstName  string  `json:"first_name"`
	LastName   string  `json:"last_name"`
	Nickname   *string `json:"nickname"`
	AvatarPath *string `json:"avatar_path"`
}

// ToSummary projects a User down to the embeddable shape.
func (u User) ToSummary() UserSummary {
	return UserSummary{
		ID: u.ID, FirstName: u.FirstName, LastName: u.LastName,
		Nickname: u.Nickname, AvatarPath: u.AvatarPath,
	}
}

// Viewer states, closed enums the UI switches on directly.
const (
	ViewerSelf      = "self"
	ViewerNone      = "none"
	ViewerRequested = "requested"
	ViewerFollowing = "following"
)

// Profile is GET /api/users/:id. The private block is nil unless the viewer is
// allowed to see it: the owner, a follower, or anyone if the profile is public.
type Profile struct {
	UserSummary
	IsPublic       bool   `json:"is_public"`
	ViewerState    string `json:"viewer_state"`
	FollowerCount  int    `json:"follower_count"`
	FollowingCount int    `json:"following_count"`
	// FollowsYou is true when this user follows the viewer, so the viewer can
	// be offered "Follow back". Always false on your own profile.
	FollowsYou bool `json:"follows_you"`

	Email       *string `json:"email"`
	DateOfBirth *string `json:"date_of_birth"`
	AboutMe     *string `json:"about_me"`
}

// UserSearchResult is one match from the user directory, carrying the
// viewer's follow state so its button is right straight away.
type UserSearchResult struct {
	UserSummary
	ViewerState string `json:"viewer_state"`
	FollowsYou  bool   `json:"follows_you"`
}

// Post privacy, closed enum matching the CHECK constraint on posts.privacy.
const (
	PrivacyPublic        = "public"
	PrivacyAlmostPrivate = "almost_private"
	PrivacyPrivate       = "private"
	// PrivacyFriends is visible to people the author follows who also
	// follow the author back.
	PrivacyFriends = "friends"
)

// Post is one entry in a feed or a group. group_id is null for a normal post
// and set for a group post, where membership replaces privacy. Title is the
// headline and Content its description; Title is empty for posts written
// before titles existed.
type Post struct {
	ID           int64       `json:"id"`
	Author       UserSummary `json:"author"`
	GroupID      *int64      `json:"group_id"`
	Title        string      `json:"title"`
	Content      string      `json:"content"`
	ImagePath    *string     `json:"image_path"`
	Privacy      string      `json:"privacy"`
	Category     string      `json:"category"`
	CommentCount int         `json:"comment_count"`
	// Score is upvotes minus downvotes. ViewerVote is the reader's own vote on
	// this post -- 1, -1, or 0 for not voted -- which is what the arrows
	// highlight, and it is why a post has to be loaded for a particular
	// viewer rather than cached once for everybody.
	Score      int       `json:"score"`
	ViewerVote int       `json:"viewer_vote"`
	CreatedAt  time.Time `json:"created_at"`
}

// Comment inherits its post's visibility, so it carries no privacy of its own.
type Comment struct {
	ID        int64       `json:"id"`
	PostID    int64       `json:"post_id"`
	Author    UserSummary `json:"author"`
	Content   string      `json:"content"`
	ImagePath *string     `json:"image_path"`
	CreatedAt time.Time   `json:"created_at"`
}

// FollowRequest is a pending follow against a private profile.
type FollowRequest struct {
	ID        int64       `json:"id"`
	Requester UserSummary `json:"requester"`
	Status    string      `json:"status"`
	CreatedAt time.Time   `json:"created_at"`
}

// Page is the cursor-paginated list envelope. NextBefore is null on the last
// page; pass it back as ?before= to fetch the next one.
type Page[T any] struct {
	Items      []T    `json:"items"`
	NextBefore *int64 `json:"next_before"`
}
