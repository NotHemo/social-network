// Phase 2 (Person 1: comments)

package services

import (
	"database/sql"
	"errors"
	"time"

	"social-network/backend/models"
)

var ErrCommentNotFound = errors.New("comment not found")

type CommentService struct {
	db *sql.DB
}

func NewCommentService(db *sql.DB) *CommentService {
	return &CommentService{db: db}
}

// Create adds a comment. The caller must already have proved the post is
// visible to authorID by loading it through PostService.
func (s *CommentService) Create(postID, authorID int64, content string, imagePath *string) (int64, time.Time, error) {
	if err := claimUpload(s.db, imagePath); err != nil {
		return 0, time.Time{}, err
	}
	createdAt := time.Now().UTC()
	res, err := s.db.Exec(
		`INSERT INTO comments (post_id, author_id, content, image_path, created_at)
		 VALUES (?, ?, ?, ?, ?)`,
		postID, authorID, content, imagePath, createdAt,
	)
	if err != nil {
		return 0, time.Time{}, err
	}
	id, err := res.LastInsertId()
	if err != nil {
		return 0, time.Time{}, err
	}
	// Returned so the 201 body carries the real timestamp; building the
	// response without it shipped a zero date to the client.
	return id, createdAt, nil
}

// ListForPost returns a post's comments oldest-first, which is how a thread
// reads. Visibility is the post's; a comment has none of its own.
func (s *CommentService) ListForPost(postID int64) ([]models.Comment, error) {
	rows, err := s.db.Query(
		`SELECT c.id, c.post_id, c.content, c.image_path, c.created_at,
		        u.id, u.first_name, u.last_name, u.nickname, u.avatar_path
		 FROM comments c JOIN users u ON u.id = c.author_id
		 WHERE c.post_id = ? ORDER BY c.id ASC`, postID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	out := []models.Comment{}
	for rows.Next() {
		var c models.Comment
		if err := rows.Scan(&c.ID, &c.PostID, &c.Content, &c.ImagePath, &c.CreatedAt,
			&c.Author.ID, &c.Author.FirstName, &c.Author.LastName,
			&c.Author.Nickname, &c.Author.AvatarPath); err != nil {
			return nil, err
		}
		out = append(out, c)
	}
	return out, rows.Err()
}

// Delete removes a comment, but only for its author; to anyone else it reports
// ErrCommentNotFound, the same answer as for one that does not exist. The
// image path it used, if any, comes back so the caller can remove the file.
func (s *CommentService) Delete(authorID, commentID int64) (*string, error) {
	var imagePath *string
	err := s.db.QueryRow(
		`DELETE FROM comments WHERE id = ? AND author_id = ? RETURNING image_path`,
		commentID, authorID,
	).Scan(&imagePath)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, ErrCommentNotFound
	}
	if err != nil {
		return nil, err
	}
	// The row is gone; report the file as removable only if nothing else
	// points at it.
	if imagePath != nil && len(unreferencedUploads(s.db, []string{*imagePath})) == 0 {
		return nil, nil
	}
	return imagePath, nil
}
