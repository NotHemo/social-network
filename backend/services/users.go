package services

import (
	"database/sql"
	"errors"
	"time"

	"social-network/backend/models"
)

var ErrUserNotFound = errors.New("user not found")

type UserService struct {
	db *sql.DB
}

func NewUserService(db *sql.DB) *UserService {
	return &UserService{db: db}
}

type NewUser struct {
	Email        string
	PasswordHash string
	FirstName    string
	LastName     string
	DateOfBirth  string
	AvatarPath   *string
	Nickname     *string
	AboutMe      *string
}

// Create inserts a new user. Returns models.ErrConflict-shaped info via the
// caller checking sqlite's UNIQUE constraint error (see handlers/auth.go).
func (s *UserService) Create(u NewUser) (models.User, error) {
	now := time.Now().UTC()
	res, err := s.db.Exec(
		`INSERT INTO users (email, password_hash, first_name, last_name, date_of_birth, avatar_path, nickname, about_me, is_public, created_at, updated_at)
		 VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`,
		u.Email, u.PasswordHash, u.FirstName, u.LastName, u.DateOfBirth, u.AvatarPath, u.Nickname, u.AboutMe, now, now,
	)
	if err != nil {
		return models.User{}, err
	}
	id, err := res.LastInsertId()
	if err != nil {
		return models.User{}, err
	}
	return s.GetByID(id)
}

func (s *UserService) GetByID(id int64) (models.User, error) {
	return s.scanOne(s.db.QueryRow(
		`SELECT id, email, password_hash, first_name, last_name, date_of_birth, avatar_path, nickname, about_me, is_public, created_at, updated_at
		 FROM users WHERE id = ?`, id))
}

func (s *UserService) GetByEmail(email string) (models.User, error) {
	return s.scanOne(s.db.QueryRow(
		`SELECT id, email, password_hash, first_name, last_name, date_of_birth, avatar_path, nickname, about_me, is_public, created_at, updated_at
		 FROM users WHERE email = ?`, email))
}

// GetByEmailOrNickname backs the login form's single "email or nickname"
// field, with the typed value prepared two ways: email lowercased in Go, the
// way Register stores addresses, and nickname merely trimmed, so SQLite's
// LOWER() folds both sides of that comparison identically (it only folds
// ASCII, so Go-lowercasing "Émile" would never match).
//
// One query checks both columns through their indexes (SQLite plans it as a
// MULTI-INDEX OR). The nickname index is partial, so its WHERE conditions are
// repeated here; without them the planner cannot use it and scans the table.
//
// Nicknames may contain "@", so the input's shape cannot decide which column
// it names. If a nickname ever equals someone else's email, the email wins.
func (s *UserService) GetByEmailOrNickname(email, nickname string) (models.User, error) {
	return s.scanOne(s.db.QueryRow(
		`SELECT id, email, password_hash, first_name, last_name, date_of_birth, avatar_path, nickname, about_me, is_public, created_at, updated_at
		 FROM users
		 WHERE email = ?1
		    OR (LOWER(nickname) = LOWER(?2) AND nickname IS NOT NULL AND nickname <> '')
		 ORDER BY email = ?1 DESC
		 LIMIT 1`, email, nickname))
}

// NicknameTaken answers the register form's live availability check. Case
// insensitive to match the unique index, and it returns only a boolean —
// never a row — so the endpoint cannot be used to read anyone's account.
func (s *UserService) NicknameTaken(nickname string) (bool, error) {
	var one int
	err := s.db.QueryRow(
		`SELECT 1 FROM users WHERE LOWER(nickname) = LOWER(?) LIMIT 1`,
		nickname,
	).Scan(&one)
	if errors.Is(err, sql.ErrNoRows) {
		return false, nil
	}
	if err != nil {
		return false, err
	}
	return true, nil
}

// Search finds users by first name, last name, or nickname, so someone can
// be found to message or invite to a group. Excludes the viewer themself —
// there is no reason to "find" yourself in this list.
// Each result carries the viewer's follow state and whether that user follows
// the viewer, worked out in the same query so the list costs one round trip.
func (s *UserService) Search(viewerID int64, query string, limit int) ([]models.UserSearchResult, error) {
	if limit <= 0 || limit > 50 {
		limit = 20
	}
	like := likeContains(query)
	rows, err := s.db.Query(
		`SELECT u.id, u.first_name, u.last_name, u.nickname, u.avatar_path,
		        CASE
		          WHEN EXISTS (SELECT 1 FROM followers f
		                       WHERE f.follower_id = ?1 AND f.followee_id = u.id) THEN 'following'
		          WHEN EXISTS (SELECT 1 FROM follow_requests r
		                       WHERE r.requester_id = ?1 AND r.target_id = u.id AND r.status = 'pending') THEN 'requested'
		          ELSE 'none'
		        END,
		        EXISTS (SELECT 1 FROM followers f WHERE f.follower_id = u.id AND f.followee_id = ?1)
		 FROM users u
		 WHERE u.id != ?1
		   AND (u.first_name LIKE ?2 ESCAPE '\'
		        OR u.last_name LIKE ?2 ESCAPE '\'
		        OR u.nickname LIKE ?2 ESCAPE '\')
		 ORDER BY u.first_name, u.last_name
		 LIMIT ?3`,
		viewerID, like, limit,
	)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	out := []models.UserSearchResult{}
	for rows.Next() {
		var u models.UserSearchResult
		if err := rows.Scan(&u.ID, &u.FirstName, &u.LastName, &u.Nickname, &u.AvatarPath,
			&u.ViewerState, &u.FollowsYou); err != nil {
			return nil, err
		}
		out = append(out, u)
	}
	return out, rows.Err()
}

func (s *UserService) scanOne(row *sql.Row) (models.User, error) {
	var u models.User
	err := row.Scan(&u.ID, &u.Email, &u.PasswordHash, &u.FirstName, &u.LastName, &u.DateOfBirth,
		&u.AvatarPath, &u.Nickname, &u.AboutMe, &u.IsPublic, &u.CreatedAt, &u.UpdatedAt)
	if errors.Is(err, sql.ErrNoRows) {
		return models.User{}, ErrUserNotFound
	}
	if err != nil {
		return models.User{}, err
	}
	return u, nil
}

// --- message privacy (migration 000019) -----------------------------------

// Who may send a user a private message. The recipient's own choice decides;
// canSendExpr in messages.go turns each value into the follow test it needs.
const (
	// MessagePrivacyOpen lets anyone signed in write.
	MessagePrivacyOpen = "open"
	// MessagePrivacyConnected is the project's rule and the default: at least
	// one of the two follows the other.
	MessagePrivacyConnected = "connected"
	// MessagePrivacyFollowers asks the sender to follow the recipient first.
	MessagePrivacyFollowers = "followers"
	// MessagePrivacyFriends asks for a follow in both directions.
	MessagePrivacyFriends = "friends"
)

// ValidMessagePrivacy guards the column, which SQLite cannot CHECK after the
// fact (see migration 000019).
func ValidMessagePrivacy(value string) bool {
	switch value {
	case MessagePrivacyOpen, MessagePrivacyConnected, MessagePrivacyFollowers, MessagePrivacyFriends:
		return true
	}
	return false
}

// ReadReceipts reports whether this user lets the other side see when they
// have read a message.
func (s *UserService) ReadReceipts(userID int64) (bool, error) {
	var on bool
	err := s.db.QueryRow(`SELECT read_receipts FROM users WHERE id = ?`, userID).Scan(&on)
	if errors.Is(err, sql.ErrNoRows) {
		return false, ErrUserNotFound
	}
	return on, err
}

// SetReadReceipts stores the switch.
func (s *UserService) SetReadReceipts(userID int64, on bool) error {
	_, err := s.db.Exec(`UPDATE users SET read_receipts = ?, updated_at = ? WHERE id = ?`,
		on, time.Now().UTC(), userID)
	return err
}

// ReceiptsShared reports whether both of them keep read receipts on, which is
// what the green ticks need: if either one opts out, neither is told.
func (s *UserService) ReceiptsShared(a, b int64) (bool, error) {
	var both bool
	// COALESCE matters: a missing user makes the inner SELECT NULL, and
	// "NULL AND 1" is NULL, which will not scan into a bool. Treating an
	// absent account as receipts-off fails in the safe direction.
	err := s.db.QueryRow(
		`SELECT COALESCE((SELECT read_receipts FROM users WHERE id = ?1), 0)
		    AND COALESCE((SELECT read_receipts FROM users WHERE id = ?2), 0)`, a, b).Scan(&both)
	if errors.Is(err, sql.ErrNoRows) {
		return false, nil
	}
	return both, err
}

// MessagePrivacy returns one user's setting.
func (s *UserService) MessagePrivacy(userID int64) (string, error) {
	var value string
	err := s.db.QueryRow(`SELECT message_privacy FROM users WHERE id = ?`, userID).Scan(&value)
	if errors.Is(err, sql.ErrNoRows) {
		return "", ErrUserNotFound
	}
	return value, err
}

// SetMessagePrivacy stores an already validated setting.
func (s *UserService) SetMessagePrivacy(userID int64, value string) error {
	_, err := s.db.Exec(`UPDATE users SET message_privacy = ?, updated_at = ? WHERE id = ?`,
		value, time.Now().UTC(), userID)
	return err
}
