package services

import (
	"database/sql"
	"errors"
	"time"

	"github.com/google/uuid"

	"social-network/backend/models"
)

var ErrSessionNotFound = errors.New("session not found")

const SessionTTL = 30 * 24 * time.Hour

type SessionService struct {
	db *sql.DB
}

func NewSessionService(db *sql.DB) *SessionService {
	return &SessionService{db: db}
}

// Create issues a new session for userID and returns it. The session ID is
// the opaque value stored in the session cookie.
func (s *SessionService) Create(userID int64) (models.Session, error) {
	sess := models.Session{
		ID:        uuid.NewString(),
		UserID:    userID,
		ExpiresAt: time.Now().UTC().Add(SessionTTL),
		CreatedAt: time.Now().UTC(),
	}
	_, err := s.db.Exec(
		`INSERT INTO sessions (id, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)`,
		sess.ID, sess.UserID, sess.ExpiresAt, sess.CreatedAt,
	)
	if err != nil {
		return models.Session{}, err
	}
	return sess, nil
}

// Get looks up a session by ID. Returns ErrSessionNotFound if it doesn't
// exist or has expired.
func (s *SessionService) Get(id string) (models.Session, error) {
	var sess models.Session
	err := s.db.QueryRow(
		`SELECT id, user_id, expires_at, created_at FROM sessions WHERE id = ?`, id,
	).Scan(&sess.ID, &sess.UserID, &sess.ExpiresAt, &sess.CreatedAt)
	if errors.Is(err, sql.ErrNoRows) {
		return models.Session{}, ErrSessionNotFound
	}
	if err != nil {
		return models.Session{}, err
	}
	if time.Now().UTC().After(sess.ExpiresAt) {
		_ = s.Delete(id)
		return models.Session{}, ErrSessionNotFound
	}
	return sess, nil
}

// DeleteExpired removes sessions nobody came back for. Get() already drops an
// expired row when it is presented, but a browser that is simply never opened
// again leaves its row in the table forever; server.go sweeps on a timer.
func (s *SessionService) DeleteExpired() (int64, error) {
	res, err := s.db.Exec(`DELETE FROM sessions WHERE expires_at < ?`, time.Now().UTC())
	if err != nil {
		return 0, err
	}
	return res.RowsAffected()
}

func (s *SessionService) Delete(id string) error {
	_, err := s.db.Exec(`DELETE FROM sessions WHERE id = ?`, id)
	return err
}
