// Phase 2 (Person 1: profiles)

package services

import (
	"database/sql"
	"errors"
	"time"

	"social-network/backend/models"
)

type ProfileService struct {
	db *sql.DB
}

func NewProfileService(db *sql.DB) *ProfileService {
	return &ProfileService{db: db}
}

// ProfileUpdate carries only the fields being changed. A nil field is left
// alone, so there is no way to clear nickname or about_me through this call.
type ProfileUpdate struct {
	IsPublic   *bool
	Nickname   *string
	AboutMe    *string
	AvatarPath *string
}

func (s *ProfileService) Update(userID int64, u ProfileUpdate) error {
	sets := []string{}
	args := []any{}

	if u.IsPublic != nil {
		sets = append(sets, "is_public = ?")
		args = append(args, *u.IsPublic)
	}
	if u.Nickname != nil {
		sets = append(sets, "nickname = ?")
		args = append(args, *u.Nickname)
	}
	if u.AboutMe != nil {
		sets = append(sets, "about_me = ?")
		args = append(args, *u.AboutMe)
	}
	if u.AvatarPath != nil {
		sets = append(sets, "avatar_path = ?")
		args = append(args, *u.AvatarPath)
	}
	if len(sets) == 0 {
		return nil
	}

	// Only fixed column names are joined into the SQL; values stay bound.
	query := "UPDATE users SET " + join(sets, ", ") + ", updated_at = ? WHERE id = ?"
	args = append(args, time.Now().UTC(), userID)

	_, err := s.db.Exec(query, args...)
	return err
}

// PostsByAuthor lists a user's own posts for their profile page, still
// filtered by what the viewer is allowed to see.
//
// before is a cursor: pass the id of the oldest post already on screen to get
// the page behind it, or 0 for the first page. Without it a prolific author's
// profile simply stopped at the newest 50 posts with no way to reach the rest.
func (s *ProfileService) PostsByAuthor(viewerID, authorID, before int64, limit int) ([]models.Post, error) {
	if limit <= 0 || limit > 100 {
		limit = 50
	}
	// Ids descend with time here, so "older than" is "smaller than". The 0
	// case is written as a SQL test rather than as a second query so there is
	// only one statement to keep correct.
	query := `SELECT ` + postColumns + `
		FROM posts p JOIN users u ON u.id = p.author_id
		WHERE p.author_id = ? AND p.group_id IS NULL AND (? = 0 OR p.id < ?) AND ` + visiblePostsSQL + `
		ORDER BY p.id DESC LIMIT ?`

	// viewerID leads: postColumns binds it for the reader's own vote.
	rows, err := s.db.Query(query, viewerID, authorID, before, before, viewerID, viewerID, viewerID, viewerID, viewerID, viewerID, limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	out := []models.Post{}
	for rows.Next() {
		p, err := scanPost(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, p)
	}
	return out, rows.Err()
}

// GetUser is a thin lookup used by the profile handler.
func (s *ProfileService) GetUser(id int64) (models.User, error) {
	var u models.User
	err := s.db.QueryRow(
		`SELECT id, email, password_hash, first_name, last_name, date_of_birth,
		        avatar_path, nickname, about_me, is_public, created_at, updated_at
		 FROM users WHERE id = ?`, id,
	).Scan(&u.ID, &u.Email, &u.PasswordHash, &u.FirstName, &u.LastName, &u.DateOfBirth,
		&u.AvatarPath, &u.Nickname, &u.AboutMe, &u.IsPublic, &u.CreatedAt, &u.UpdatedAt)
	if errors.Is(err, sql.ErrNoRows) {
		return models.User{}, ErrUserNotFound
	}
	if err != nil {
		return models.User{}, err
	}
	return u, nil
}

func join(parts []string, sep string) string {
	out := ""
	for i, p := range parts {
		if i > 0 {
			out += sep
		}
		out += p
	}
	return out
}
