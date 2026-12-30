// Phase 2 (Person 1: image handling) — one upload pipeline reused by
// avatars, posts, and comments per work distribution.md.

package services

import (
	"crypto/rand"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"net/http"
	"os"
	"path/filepath"
	"strings"
)

var (
	ErrFileTooLarge = errors.New("file too large")
	ErrBadFileType  = errors.New("unsupported file type")
	ErrNotOurUpload = errors.New("not an uploaded file path")
)

// MaxUploadSize caps a single uploaded file. Chosen to comfortably fit a
// phone photo without letting someone stream an unbounded body at us.
const MaxUploadSize = 5 << 20 // 5 MiB

// allowedUploadTypes maps a sniffed MIME type to the extension we write —
// the spec requires at least JPEG, PNG and GIF.
var allowedUploadTypes = map[string]string{
	"image/jpeg": ".jpg",
	"image/png":  ".png",
	"image/gif":  ".gif",
}

type UploadService struct {
	// baseDir is the filesystem root files are written under. urlPrefix is
	// what's returned to the client and is also the prefix the static file
	// route in server.go serves back from — the two must stay in sync.
	baseDir   string
	urlPrefix string
}

func NewUploadService(baseDir, urlPrefix string) *UploadService {
	return &UploadService{baseDir: baseDir, urlPrefix: urlPrefix}
}

// uploadedFile is the subset of multipart.File this needs — narrowed so
// callers don't have to import mime/multipart just to call Save.
type uploadedFile interface {
	io.Reader
	io.Seeker
}

// Save validates and writes an uploaded file under subdir (e.g. "avatars",
// "posts", "comments") and returns the URL path to store and later serve it
// from. size is the client-declared size; the real content type is sniffed
// from the file itself rather than trusted from the request.
func (s *UploadService) Save(subdir string, file uploadedFile, size int64) (string, error) {
	if size > MaxUploadSize {
		return "", ErrFileTooLarge
	}

	sniff := make([]byte, 512)
	n, err := file.Read(sniff)
	if err != nil && err != io.EOF {
		return "", err
	}
	contentType := http.DetectContentType(sniff[:n])
	ext, ok := allowedUploadTypes[contentType]
	if !ok {
		return "", ErrBadFileType
	}
	if _, err := file.Seek(0, io.SeekStart); err != nil {
		return "", err
	}

	dir := filepath.Join(s.baseDir, subdir)
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return "", err
	}

	name, err := randomFilename()
	if err != nil {
		return "", err
	}
	name += ext

	dst, err := os.Create(filepath.Join(dir, name))
	if err != nil {
		return "", err
	}
	defer dst.Close()

	if _, err := io.Copy(dst, file); err != nil {
		return "", err
	}

	return fmt.Sprintf("%s/%s/%s", s.urlPrefix, subdir, name), nil
}

// Remove deletes a file Save wrote, given the URL path Save returned. Paths
// that are not ours (another prefix, or one that climbs out with "..") are
// refused, and a file that is already gone is not an error.
func (s *UploadService) Remove(urlPath string) error {
	rel, ok := strings.CutPrefix(urlPath, s.urlPrefix+"/")
	if !ok {
		return ErrNotOurUpload
	}
	rel = filepath.FromSlash(rel)
	if !filepath.IsLocal(rel) {
		return ErrNotOurUpload
	}
	err := os.Remove(filepath.Join(s.baseDir, rel))
	if errors.Is(err, fs.ErrNotExist) {
		return nil
	}
	return err
}

func randomFilename() (string, error) {
	b := make([]byte, 16)
	if _, err := rand.Read(b); err != nil {
		return "", err
	}
	return hex.EncodeToString(b), nil
}
