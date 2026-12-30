// Phase 2 (Person 1: followers)

package services

import (
	"database/sql"
	"errors"
	"time"

	"github.com/mattn/go-sqlite3"

	"social-network/backend/models"
)

var (
	ErrFollowSelf      = errors.New("cannot follow yourself")
	ErrRequestNotFound = errors.New("follow request not found")
)

// Follow outcomes, so the handler can tell the UI which one happened.
const (
	FollowAccepted  = "following"
	FollowRequested = "requested"
)

type FollowService struct {
	db *sql.DB
}

func NewFollowService(db *sql.DB) *FollowService {
	return &FollowService{db: db}
}

// Follow follows immediately when the target is public, or files a request
// when private. Returns the outcome, for a request its ID, and whether this
// call is the one that created the follow. That last one is false when the
// follow already existed (a repeated click, a second tab), which is what lets
// the caller notify the target exactly once.
func (s *FollowService) Follow(followerID, targetID int64) (string, int64, bool, error) {
	if followerID == targetID {
		return "", 0, false, ErrFollowSelf
	}

	var isPublic bool
	err := s.db.QueryRow(`SELECT is_public FROM users WHERE id = ?`, targetID).Scan(&isPublic)
	if errors.Is(err, sql.ErrNoRows) {
		return "", 0, false, ErrUserNotFound
	}
	if err != nil {
		return "", 0, false, err
	}

	if isPublic {
		// OR IGNORE so following twice is a no-op rather than a 500. The row
		// count says which call actually inserted: the statement is atomic, so
		// two racing requests cannot both see 1.
		res, err := s.db.Exec(
			`INSERT OR IGNORE INTO followers (follower_id, followee_id, created_at) VALUES (?, ?, ?)`,
			followerID, targetID, time.Now().UTC(),
		)
		if err != nil {
			return "", 0, false, err
		}
		inserted, err := res.RowsAffected()
		if err != nil {
			return "", 0, false, err
		}
		// A request filed while this account was still private would otherwise
		// stay 'pending' forever. The follow has just been granted, so there is
		// nothing left to answer: leaving the row would pin the requester's
		// button on "Requested" and leave an unanswerable card in the target's
		// notifications.
		if _, err := s.db.Exec(
			`UPDATE follow_requests SET status = 'accepted', responded_at = ?
			 WHERE requester_id = ? AND target_id = ? AND status = 'pending'`,
			time.Now().UTC(), followerID, targetID,
		); err != nil {
			return "", 0, false, err
		}
		return FollowAccepted, 0, inserted > 0, nil
	}

	following, err := s.IsFollowing(followerID, targetID)
	if err != nil {
		return "", 0, false, err
	}
	if following {
		return FollowAccepted, 0, false, nil
	}

	// Reuse an existing pending request instead of hitting the partial unique
	// index on (requester_id, target_id) WHERE status = 'pending'.
	var existing int64
	err = s.db.QueryRow(
		`SELECT id FROM follow_requests
		 WHERE requester_id = ? AND target_id = ? AND status = 'pending'`,
		followerID, targetID,
	).Scan(&existing)
	if err == nil {
		return FollowRequested, existing, false, nil
	}
	if !errors.Is(err, sql.ErrNoRows) {
		return "", 0, false, err
	}

	res, err := s.db.Exec(
		`INSERT INTO follow_requests (requester_id, target_id, status, created_at)
		 VALUES (?, ?, 'pending', ?)`,
		followerID, targetID, time.Now().UTC(),
	)
	if err != nil {
		// Lost the race: a concurrent identical request (double-click, two
		// tabs) committed between our SELECT above and this INSERT and hit
		// the partial unique index. Same outcome as if we'd found it above.
		var sqliteErr sqlite3.Error
		if errors.As(err, &sqliteErr) && sqliteErr.Code == sqlite3.ErrConstraint {
			var existing int64
			if selErr := s.db.QueryRow(
				`SELECT id FROM follow_requests
				 WHERE requester_id = ? AND target_id = ? AND status = 'pending'`,
				followerID, targetID,
			).Scan(&existing); selErr == nil {
				return FollowRequested, existing, false, nil
			}
		}
		return "", 0, false, err
	}
	id, err := res.LastInsertId()
	if err != nil {
		return "", 0, false, err
	}
	return FollowRequested, id, false, nil
}

// RemoveFollower ends followerID following userID, from userID's side: the
// counterpart of Unfollow. Removing someone who is not a follower is a no-op.
func (s *FollowService) RemoveFollower(userID, followerID int64) error {
	_, err := s.db.Exec(
		`DELETE FROM followers WHERE follower_id = ? AND followee_id = ?`,
		followerID, userID,
	)
	return err
}

// Unfollow removes the follow and withdraws any pending request.
func (s *FollowService) Unfollow(followerID, targetID int64) error {
	if _, err := s.db.Exec(
		`DELETE FROM followers WHERE follower_id = ? AND followee_id = ?`,
		followerID, targetID,
	); err != nil {
		return err
	}
	_, err := s.db.Exec(
		`DELETE FROM follow_requests
		 WHERE requester_id = ? AND target_id = ? AND status = 'pending'`,
		followerID, targetID,
	)
	return err
}

func (s *FollowService) IsFollowing(followerID, followeeID int64) (bool, error) {
	return s.exists(
		`SELECT 1 FROM followers WHERE follower_id = ? AND followee_id = ?`,
		followerID, followeeID)
}

func (s *FollowService) HasPendingRequest(requesterID, targetID int64) (bool, error) {
	return s.exists(
		`SELECT 1 FROM follow_requests
		 WHERE requester_id = ? AND target_id = ? AND status = 'pending'`,
		requesterID, targetID)
}

func (s *FollowService) exists(query string, args ...any) (bool, error) {
	var one int
	err := s.db.QueryRow(query, args...).Scan(&one)
	if errors.Is(err, sql.ErrNoRows) {
		return false, nil
	}
	if err != nil {
		return false, err
	}
	return true, nil
}

// Counts returns follower and following totals for a profile.
func (s *FollowService) Counts(userID int64) (followers, following int, err error) {
	if err = s.db.QueryRow(
		`SELECT COUNT(*) FROM followers WHERE followee_id = ?`, userID).Scan(&followers); err != nil {
		return 0, 0, err
	}
	if err = s.db.QueryRow(
		`SELECT COUNT(*) FROM followers WHERE follower_id = ?`, userID).Scan(&following); err != nil {
		return 0, 0, err
	}
	return followers, following, nil
}

// ListFollowers returns the users following userID.
func (s *FollowService) ListFollowers(userID int64) ([]models.UserSummary, error) {
	return s.listUsers(
		`SELECT u.id, u.first_name, u.last_name, u.nickname, u.avatar_path
		 FROM followers f JOIN users u ON u.id = f.follower_id
		 WHERE f.followee_id = ? ORDER BY u.first_name, u.last_name`, userID)
}

// ListFollowing returns the users userID follows.
func (s *FollowService) ListFollowing(userID int64) ([]models.UserSummary, error) {
	return s.listUsers(
		`SELECT u.id, u.first_name, u.last_name, u.nickname, u.avatar_path
		 FROM followers f JOIN users u ON u.id = f.followee_id
		 WHERE f.follower_id = ? ORDER BY u.first_name, u.last_name`, userID)
}

func (s *FollowService) listUsers(query string, userID int64) ([]models.UserSummary, error) {
	rows, err := s.db.Query(query, userID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	out := []models.UserSummary{}
	for rows.Next() {
		var u models.UserSummary
		if err := rows.Scan(&u.ID, &u.FirstName, &u.LastName, &u.Nickname, &u.AvatarPath); err != nil {
			return nil, err
		}
		out = append(out, u)
	}
	return out, rows.Err()
}

// PendingRequests returns follow requests addressed to userID.
func (s *FollowService) PendingRequests(targetID int64) ([]models.FollowRequest, error) {
	rows, err := s.db.Query(
		`SELECT fr.id, fr.status, fr.created_at,
		        u.id, u.first_name, u.last_name, u.nickname, u.avatar_path
		 FROM follow_requests fr JOIN users u ON u.id = fr.requester_id
		 WHERE fr.target_id = ? AND fr.status = 'pending'
		 ORDER BY fr.created_at DESC`, targetID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	out := []models.FollowRequest{}
	for rows.Next() {
		var fr models.FollowRequest
		if err := rows.Scan(&fr.ID, &fr.Status, &fr.CreatedAt,
			&fr.Requester.ID, &fr.Requester.FirstName, &fr.Requester.LastName,
			&fr.Requester.Nickname, &fr.Requester.AvatarPath); err != nil {
			return nil, err
		}
		out = append(out, fr)
	}
	return out, rows.Err()
}

// Respond accepts or declines a request. targetID scopes the update so one
// user cannot answer another's request. Accepting writes the follow in the
// same transaction, so a crash cannot leave an accepted request with no follow.
func (s *FollowService) Respond(requestID, targetID int64, accept bool) (int64, error) {
	tx, err := s.db.Begin()
	if err != nil {
		return 0, err
	}
	defer tx.Rollback()

	var requesterID int64
	err = tx.QueryRow(
		`SELECT requester_id FROM follow_requests
		 WHERE id = ? AND target_id = ? AND status = 'pending'`,
		requestID, targetID,
	).Scan(&requesterID)
	if errors.Is(err, sql.ErrNoRows) {
		return 0, ErrRequestNotFound
	}
	if err != nil {
		return 0, err
	}

	status := "declined"
	if accept {
		status = "accepted"
	}
	if _, err = tx.Exec(
		`UPDATE follow_requests SET status = ?, responded_at = ? WHERE id = ?`,
		status, time.Now().UTC(), requestID,
	); err != nil {
		return 0, err
	}

	if accept {
		if _, err = tx.Exec(
			`INSERT OR IGNORE INTO followers (follower_id, followee_id, created_at)
			 VALUES (?, ?, ?)`,
			requesterID, targetID, time.Now().UTC(),
		); err != nil {
			return 0, err
		}
	}

	return requesterID, tx.Commit()
}
