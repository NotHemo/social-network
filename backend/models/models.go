// Package models contains the data structs shared across handlers and
// services (User, Session, Post, Group, Notification, ...).
package models

import "time"

// User mirrors the users table. PasswordHash is never serialized to JSON.
type User struct {
	ID           int64     `json:"id"`
	Email        string    `json:"email"`
	PasswordHash string    `json:"-"`
	FirstName    string    `json:"first_name"`
	LastName     string    `json:"last_name"`
	DateOfBirth  string    `json:"date_of_birth"`
	AvatarPath   *string   `json:"avatar_path"`
	Nickname     *string   `json:"nickname"`
	AboutMe      *string   `json:"about_me"`
	IsPublic     bool      `json:"is_public"`
	CreatedAt    time.Time `json:"created_at"`
	UpdatedAt    time.Time `json:"updated_at"`
}

// CurrentUser is the locked-down payload shape for GET /api/auth/me and
// anywhere a user is embedded in another response. See work distribution.md
// "Current User Payload".
type CurrentUser struct {
	ID         int64   `json:"id"`
	Email      string  `json:"email"`
	FirstName  string  `json:"first_name"`
	LastName   string  `json:"last_name"`
	Nickname   *string `json:"nickname"`
	AvatarPath *string `json:"avatar_path"`
	IsPublic   bool    `json:"is_public"`
}

// ToCurrentUser projects a User down to the public contract shape.
func (u User) ToCurrentUser() CurrentUser {
	return CurrentUser{
		ID:         u.ID,
		Email:      u.Email,
		FirstName:  u.FirstName,
		LastName:   u.LastName,
		Nickname:   u.Nickname,
		AvatarPath: u.AvatarPath,
		IsPublic:   u.IsPublic,
	}
}

// Session mirrors the sessions table. ID is the opaque token stored in the
// session cookie.
type Session struct {
	ID        string    `json:"id"`
	UserID    int64     `json:"user_id"`
	ExpiresAt time.Time `json:"expires_at"`
	CreatedAt time.Time `json:"created_at"`
}

// Notification mirrors the notifications table. Payload is a raw JSON blob
// whose shape depends on Type — the frontend renders any type generically.
type Notification struct {
	ID        int64     `json:"id"`
	UserID    int64     `json:"user_id"`
	Type      string    `json:"type"`
	Payload   string    `json:"payload"`
	IsRead    bool      `json:"is_read"`
	CreatedAt time.Time `json:"created_at"`
}
