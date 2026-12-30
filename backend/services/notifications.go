package services

import (
	"database/sql"
	"encoding/json"
	"strings"
	"time"

	"social-network/backend/models"
)

type NotificationService struct {
	db *sql.DB
}

func NewNotificationService(db *sql.DB) *NotificationService {
	return &NotificationService{db: db}
}

// CreateNotification is the generic helper every feature's handlers call
// into (Phase 1 shared infra). notifType is one of the agreed notification
// types (e.g. "follow_request", "group_invitation", "group_join_request",
// "group_event_created", ...); payload is marshaled to JSON as-is, and the
// frontend renders it generically by notifType.
func (s *NotificationService) CreateNotification(userID int64, notifType string, payload any) (models.Notification, error) {
	raw, err := json.Marshal(payload)
	if err != nil {
		return models.Notification{}, err
	}

	now := time.Now().UTC()
	res, err := s.db.Exec(
		`INSERT INTO notifications (user_id, type, payload, is_read, created_at) VALUES (?, ?, ?, 0, ?)`,
		userID, notifType, string(raw), now,
	)
	if err != nil {
		return models.Notification{}, err
	}
	id, err := res.LastInsertId()
	if err != nil {
		return models.Notification{}, err
	}

	return models.Notification{
		ID: id, UserID: userID, Type: notifType, Payload: string(raw), IsRead: false, CreatedAt: now,
	}, nil
}

// ListForUser returns every one of a user's notifications, of every type,
// newest first. Rows created in the same second (the seeded ones, or a follow
// and a vote landing together) are ordered by id, so the list does not
// reshuffle between loads.
func (s *NotificationService) ListForUser(userID int64) ([]models.Notification, error) {
	rows, err := s.db.Query(
		`SELECT id, user_id, type, payload, is_read, created_at FROM notifications
		 WHERE user_id = ? ORDER BY created_at DESC, id DESC`, userID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	out := []models.Notification{}
	for rows.Next() {
		var n models.Notification
		if err := rows.Scan(&n.ID, &n.UserID, &n.Type, &n.Payload, &n.IsRead, &n.CreatedAt); err != nil {
			return nil, err
		}
		out = append(out, n)
	}
	return out, rows.Err()
}

// MarkRead marks a single notification as read, scoped to userID so one
// user can't mark another's notification read.
func (s *NotificationService) MarkRead(id, userID int64) error {
	_, err := s.db.Exec(`UPDATE notifications SET is_read = 1 WHERE id = ? AND user_id = ?`, id, userID)
	return err
}

// Delete Notis
func (s *NotificationService) Delete(id, userID int64) error {
	_, err := s.db.Exec(`DELETE FROM notifications WHERE id = ? AND user_id = ?`, id, userID)
	return err
}

// MaxNotificationBatch caps how many notifications one batch call may touch,
// which also bounds the IN list the queries below build.
const MaxNotificationBatch = 500

// SetRead marks the given notifications read or unread and returns the ids it
// matched. Scoped to userID: ids that belong to someone else, or no longer
// exist, are left out of the result rather than failing the whole call.
func (s *NotificationService) SetRead(userID int64, ids []int64, read bool) ([]int64, error) {
	if len(ids) == 0 {
		return []int64{}, nil
	}
	marks, args := idPlaceholders(ids)
	return s.returningIDs(
		`UPDATE notifications SET is_read = ? WHERE user_id = ? AND id IN (`+marks+`) RETURNING id`,
		append([]any{read, userID}, args...)...,
	)
}

// DeleteMany deletes the given notifications and returns the ids it removed,
// scoped to userID the same way SetRead is.
func (s *NotificationService) DeleteMany(userID int64, ids []int64) ([]int64, error) {
	if len(ids) == 0 {
		return []int64{}, nil
	}
	marks, args := idPlaceholders(ids)
	return s.returningIDs(
		`DELETE FROM notifications WHERE user_id = ? AND id IN (`+marks+`) RETURNING id`,
		append([]any{userID}, args...)...,
	)
}

func (s *NotificationService) returningIDs(query string, args ...any) ([]int64, error) {
	rows, err := s.db.Query(query, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []int64{}
	for rows.Next() {
		var id int64
		if err := rows.Scan(&id); err != nil {
			return nil, err
		}
		out = append(out, id)
	}
	return out, rows.Err()
}

// idPlaceholders gives "?,?,?" and the matching arguments for an IN list.
func idPlaceholders(ids []int64) (string, []any) {
	args := make([]any, len(ids))
	for i, id := range ids {
		args[i] = id
	}
	return strings.TrimSuffix(strings.Repeat("?,", len(ids)), ","), args
}

// DeleteByRef removes userID's notifications of notifType whose payload key
// refKey (a fixed key from the caller, such as "invitation_id", never user
// input) equals refID, and returns their ids.
func (s *NotificationService) DeleteByRef(userID int64, notifType, refKey string, refID int64) ([]int64, error) {
	return s.returningIDs(
		`DELETE FROM notifications
		 WHERE user_id = ? AND type = ? AND json_extract(payload, ?) = ?
		 RETURNING id`,
		userID, notifType, "$."+refKey, refID,
	)
}

// DeletePostVote removes authorID's like/dislike cards from voterID about
// postID and returns their ids. A vote is one card per voter per post, so the
// caller clears the old one before saying what the vote is now, or when the
// vote is taken back.
func (s *NotificationService) DeletePostVote(authorID, voterID, postID int64) ([]int64, error) {
	return s.returningIDs(
		`DELETE FROM notifications
		 WHERE user_id = ? AND type IN ('post_liked', 'post_disliked')
		   AND json_extract(payload, '$.voter.id') = ?
		   AND json_extract(payload, '$.post_id') = ?
		 RETURNING id`,
		authorID, voterID, postID,
	)
}

// DeletePostComment removes the post_commented card about commentID, once the
// comment itself is deleted, and returns whose it was and its ids so their
// open tabs can be told. userID is 0 when there was no card (a comment on
// your own post never makes one).
func (s *NotificationService) DeletePostComment(commentID int64) (int64, []int64, error) {
	rows, err := s.db.Query(
		`DELETE FROM notifications
		 WHERE type = 'post_commented' AND json_extract(payload, '$.comment_id') = ?
		 RETURNING id, user_id`,
		commentID,
	)
	if err != nil {
		return 0, nil, err
	}
	defer rows.Close()
	var userID int64
	ids := []int64{}
	for rows.Next() {
		var id int64
		if err := rows.Scan(&id, &userID); err != nil {
			return 0, nil, err
		}
		ids = append(ids, id)
	}
	return userID, ids, rows.Err()
}

// DeleteFollowRequest removes targetID's follow_request cards from
// requesterID and returns their ids, so the target's open tabs can be told.
func (s *NotificationService) DeleteFollowRequest(targetID, requesterID int64) ([]int64, error) {
	return s.returningIDs(
		`DELETE FROM notifications
		 WHERE user_id = ? AND type = 'follow_request'
		   AND json_extract(payload, '$.requester.id') = ?
		 RETURNING id`,
		targetID, requesterID,
	)
}
