// Phase 2 (Person 1: shared handler helpers)

package handlers

import (
	"encoding/json"
	"log"
	"net/http"
	"strconv"
	"strings"

	"social-network/backend/httpx"
	"social-network/backend/middleware"
	"social-network/backend/models"
)

// maxBodyBytes caps every JSON request body. Without this a client can stream
// gigabytes into json.Decode and the server holds all of it.
const maxBodyBytes = 1 << 20 // 1 MiB

// pathID reads a {name} segment from the route pattern as an int64.
func pathID(r *http.Request, name string) (int64, bool) {
	id, err := strconv.ParseInt(r.PathValue(name), 10, 64)
	if err != nil || id <= 0 {
		return 0, false
	}
	return id, true
}

// queryInt reads an optional numeric query parameter, falling back to def.
func queryInt(r *http.Request, name string, def int) int {
	raw := r.URL.Query().Get(name)
	if raw == "" {
		return def
	}
	n, err := strconv.Atoi(raw)
	if err != nil {
		return def
	}
	return n
}

func queryInt64(r *http.Request, name string) int64 {
	n, err := strconv.ParseInt(r.URL.Query().Get(name), 10, 64)
	if err != nil {
		return 0
	}
	return n
}

// decodeJSON reads a capped, strict JSON body. It writes the error response
// itself and returns false when the body is unusable.
func decodeJSON(w http.ResponseWriter, r *http.Request, dst any) bool {
	r.Body = http.MaxBytesReader(w, r.Body, maxBodyBytes)

	dec := json.NewDecoder(r.Body)
	dec.DisallowUnknownFields()
	if err := dec.Decode(dst); err != nil {
		httpx.WriteError(w, models.ErrValidation, "invalid request body")
		return false
	}
	return true
}

// trimmed normalizes a text field and reports whether it fits the limit.
func trimmed(s string, max int) (string, bool) {
	s = strings.TrimSpace(s)
	return s, s != "" && len([]rune(s)) <= max
}

// optionalText caps a nullable text field. An empty string becomes nil.
func optionalText(s *string, max int) (*string, bool) {
	if s == nil {
		return nil, true
	}
	v := strings.TrimSpace(*s)
	if v == "" {
		return nil, true
	}
	if len([]rune(v)) > max {
		return nil, false
	}
	return &v, true
}

// currentUser pulls the session user out of the request context, writing the
// 401 itself when the route was somehow reached unauthenticated.
func currentUser(w http.ResponseWriter, r *http.Request) (models.User, bool) {
	user, ok := middleware.UserFromContext(r.Context())
	if !ok {
		httpx.WriteError(w, models.ErrUnauthorized, "authentication required")
		return models.User{}, false
	}
	return user, true
}

// requireID reads a path ID, writing the 400 itself when it is missing or junk.
func requireID(w http.ResponseWriter, r *http.Request, name, message string) (int64, bool) {
	id, ok := pathID(r, name)
	if !ok {
		httpx.WriteError(w, models.ErrValidation, message)
		return 0, false
	}
	return id, true
}

// internal logs the real error and returns the generic one. No SQL text,
// stack trace, or path ever reaches the client.
func internal(w http.ResponseWriter, what string, err error) {
	log.Printf("%s: %v", what, err)
	httpx.WriteError(w, models.ErrInternal, "something went wrong")
}

// validUploadPath reports whether s is nil or a path our own upload
// endpoint could have produced. Rejects externally-hosted URLs (so a JSON
// body can't set someone's avatar to an arbitrary tracking-pixel URL) and
// any ".." segment.
func validUploadPath(s *string) bool {
	if s == nil {
		return true
	}
	return strings.HasPrefix(*s, "/uploads/") && !strings.Contains(*s, "..")
}
