// Package middleware holds cross-cutting HTTP middleware.
package middleware

import (
	"context"
	"net/http"

	"social-network/backend/httpx"
	"social-network/backend/models"
	"social-network/backend/services"
)

// CookieName is the session cookie every login/logout/auth check agrees on.
const CookieName = "session_id"

type ctxKey int

const userCtxKey ctxKey = iota

// Auth resolves the session cookie to a current user and attaches it to the
// request context. Every later handler (posts, groups, notifications, the
// WebSocket upgrade, ...) depends on this running first.
//
// Person 2: the WS handshake should reuse this exact lookup (session
// cookie -> sessions table -> user) rather than re-implementing it —
// see UserFromRequest below for a version you can call directly instead
// of wrapping a handler.
func Auth(sessions *services.SessionService, users *services.UserService) func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			user, err := userFromRequest(r, sessions, users)
			if err != nil {
				httpx.WriteError(w, models.ErrUnauthorized, "authentication required")
				return
			}
			ctx := context.WithValue(r.Context(), userCtxKey, user)
			next.ServeHTTP(w, r.WithContext(ctx))
		})
	}
}

// UserFromRequest resolves the current user from a request's session
// cookie without wrapping a handler chain — useful for the WebSocket
// upgrade handler, which authenticates once at connect time.
func UserFromRequest(r *http.Request, sessions *services.SessionService, users *services.UserService) (models.User, error) {
	return userFromRequest(r, sessions, users)
}

func userFromRequest(r *http.Request, sessions *services.SessionService, users *services.UserService) (models.User, error) {
	cookie, err := r.Cookie(CookieName)
	if err != nil {
		return models.User{}, err
	}
	sess, err := sessions.Get(cookie.Value)
	if err != nil {
		return models.User{}, err
	}
	return users.GetByID(sess.UserID)
}

// UserFromContext retrieves the current user attached by Auth. Only call
// this from within a handler wrapped by Auth.
func UserFromContext(ctx context.Context) (models.User, bool) {
	u, ok := ctx.Value(userCtxKey).(models.User)
	return u, ok
}
