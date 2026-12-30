// Phase 2 (Person 1: image handling)

package handlers

import (
	"errors"
	"net/http"

	"social-network/backend/httpx"
	"social-network/backend/models"
	"social-network/backend/services"
)

type UploadHandlers struct {
	Uploads *services.UploadService
}

// allowedUploadKinds maps the client-facing ?kind= value to the on-disk
// subdirectory, so the request can't write outside the three folders below.
var allowedUploadKinds = map[string]string{
	"avatar":  "avatars",
	"post":    "posts",
	"comment": "comments",
}

// Create is POST /api/uploads?kind=avatar|post|comment, multipart field
// "file". Returns {"path": "/uploads/avatars/<name>.jpg"} — hand that
// straight back as avatar_path / image_path to whichever endpoint it's for.
func (h *UploadHandlers) Create(w http.ResponseWriter, r *http.Request) {
	if _, ok := currentUser(w, r); !ok {
		return
	}

	subdir, ok := allowedUploadKinds[r.URL.Query().Get("kind")]
	if !ok {
		httpx.WriteError(w, models.ErrValidation, "kind must be avatar, post or comment")
		return
	}

	// Cap the whole body, not just the declared file size, so a client can't
	// just lie about Content-Length and stream past the limit anyway.
	r.Body = http.MaxBytesReader(w, r.Body, services.MaxUploadSize+(1<<20))
	if err := r.ParseMultipartForm(services.MaxUploadSize); err != nil {
		httpx.WriteError(w, models.ErrValidation, "file is required and must be under 5MB")
		return
	}
	file, header, err := r.FormFile("file")
	if err != nil {
		httpx.WriteError(w, models.ErrValidation, "file is required")
		return
	}
	defer file.Close()

	path, err := h.Uploads.Save(subdir, file, header.Size)
	switch {
	case errors.Is(err, services.ErrFileTooLarge):
		httpx.WriteError(w, models.ErrValidation, "file must be under 5MB")
		return
	case errors.Is(err, services.ErrBadFileType):
		httpx.WriteError(w, models.ErrValidation, "only JPEG, PNG and GIF images are allowed")
		return
	case err != nil:
		internal(w, "upload", err)
		return
	}

	httpx.WriteJSON(w, http.StatusCreated, map[string]string{"path": path})
}
