// Package httpx holds tiny HTTP response helpers shared by handlers and
// middleware. Split out from handlers so middleware (which runs before
// handlers) can depend on it without an import cycle.
package httpx

import (
	"encoding/json"
	"net/http"

	"social-network/backend/models"
)

// WriteJSON writes v as a JSON response with the given status code.
func WriteJSON(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(v)
}

// statusForCode maps the agreed error codes to HTTP status codes so every
// handler stays consistent without repeating the mapping.
func statusForCode(code string) int {
	switch code {
	case models.ErrValidation:
		return http.StatusBadRequest
	case models.ErrUnauthorized:
		return http.StatusUnauthorized
	case models.ErrForbidden:
		return http.StatusForbidden
	case models.ErrNotFound:
		return http.StatusNotFound
	case models.ErrConflict:
		return http.StatusConflict
	case models.ErrRateLimited:
		return http.StatusTooManyRequests
	default:
		return http.StatusInternalServerError
	}
}

// WriteError writes the standard {"error": {"code","message"}} envelope
// with the status derived from code.
func WriteError(w http.ResponseWriter, code, message string) {
	WriteJSON(w, statusForCode(code), models.NewError(code, message))
}
