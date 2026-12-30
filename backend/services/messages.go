// Phase 2 (Person 2: private and group chat)

package services

import (
	"database/sql"
	"errors"
	"fmt"
	"time"

	"social-network/backend/models"
)

var ErrNotEligible = errors.New("not allowed to message this user")

// canSendExpr is the one definition of who may message whom, and it is the
// recipient's own setting (users.message_privacy, chosen in Settings) that
// decides which follow relationship the sender needs:
//
//	connected  at least one of the two follows the other — the project's rule,
//	           and the default every account starts on
//	followers  the sender follows the recipient
//	friends    they follow each other
//	open       anyone signed in
//
// Both sides are passed as SQL expressions, so the same test works with bind
// markers (?1, ?2) and with a column from the surrounding query.
//
// The subject's "or the recipient has a public profile" clause describes live
// delivery, not permission; as permission it would let strangers message every
// public account, which contradicts the split doc.
func canSendExpr(sender, recipient string) string {
	// The sender <> recipient test is not redundant: the followers table's own
	// CHECK blocks a self-follow, which covers three of the four settings, but
	// 'open' matches on the recipient row alone and would otherwise let an
	// account start a conversation with itself.
	return fmt.Sprintf(`
	(%[1]s <> %[2]s AND EXISTS (SELECT 1 FROM users mp WHERE mp.id = %[2]s AND (
	            mp.message_privacy = 'open'
	         OR (mp.message_privacy = 'connected' AND (
	                EXISTS (SELECT 1 FROM followers f WHERE f.follower_id = %[1]s AND f.followee_id = %[2]s)
	             OR EXISTS (SELECT 1 FROM followers f WHERE f.follower_id = %[2]s AND f.followee_id = %[1]s)))
	         OR (mp.message_privacy = 'followers'
	             AND EXISTS (SELECT 1 FROM followers f WHERE f.follower_id = %[1]s AND f.followee_id = %[2]s))
	         OR (mp.message_privacy = 'friends'
	             AND EXISTS (SELECT 1 FROM followers f WHERE f.follower_id = %[1]s AND f.followee_id = %[2]s)
	             AND EXISTS (SELECT 1 FROM followers f WHERE f.follower_id = %[2]s AND f.followee_id = %[1]s)))))`,
		sender, recipient)
}

// canSendSQL binds the sender as ?1 and the recipient as ?2.
var canSendSQL = canSendExpr("?1", "?2")

type MessageService struct {
	db *sql.DB
}

func NewMessageService(db *sql.DB) *MessageService {
	return &MessageService{db: db}
}

// CanSend answers the eligibility question for the history, typing and
// conversation-list handlers. It is directional: the recipient's setting
// decides, so A may be allowed to write to B while B is not allowed to write
// to A.
func (s *MessageService) CanSend(senderID, recipientID int64) (bool, error) {
	var one int
	err := s.db.QueryRow(`SELECT 1 WHERE `+canSendSQL, senderID, recipientID).Scan(&one)
	if errors.Is(err, sql.ErrNoRows) {
		return false, nil
	}
	if err != nil {
		return false, err
	}
	return true, nil
}

// Delivery is one sender's messages that have just reached their recipient,
// so the sender's tabs can move those ticks along.
type Delivery struct {
	SenderID int64
	IDs      []int64
	At       time.Time
}

// MarkDelivered stamps everything addressed to recipientID that had not
// reached them yet, and reports it per sender. Called when they connect: a
// message written while they were away is delivered the moment they are
// back, exactly like the second tick arriving late.
func (s *MessageService) MarkDelivered(recipientID int64) ([]Delivery, error) {
	at := time.Now().UTC()
	rows, err := s.db.Query(
		`UPDATE private_messages SET delivered_at = ?1
		 WHERE recipient_id = ?2 AND delivered_at IS NULL
		 RETURNING id, sender_id`, at, recipientID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	bySender := map[int64][]int64{}
	order := []int64{}
	for rows.Next() {
		var id, senderID int64
		if err := rows.Scan(&id, &senderID); err != nil {
			return nil, err
		}
		if _, seen := bySender[senderID]; !seen {
			order = append(order, senderID)
		}
		bySender[senderID] = append(bySender[senderID], id)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}

	out := make([]Delivery, 0, len(order))
	for _, senderID := range order {
		out = append(out, Delivery{SenderID: senderID, IDs: bySender[senderID], At: at})
	}
	return out, nil
}

// MarkDeliveredNow stamps one message as it goes out to a recipient who is
// already connected.
func (s *MessageService) MarkDeliveredNow(messageID int64) (time.Time, error) {
	at := time.Now().UTC()
	_, err := s.db.Exec(
		`UPDATE private_messages SET delivered_at = ? WHERE id = ? AND delivered_at IS NULL`,
		at, messageID)
	return at, err
}

// Connected reports the plain follow connection — at least one of the two
// follows the other — with no message setting involved. Presence uses it, so
// choosing a stricter (or looser) message setting never changes who can see
// that you are online.
func (s *MessageService) Connected(a, b int64) (bool, error) {
	var one int
	err := s.db.QueryRow(
		`SELECT 1 WHERE EXISTS (SELECT 1 FROM followers f
		                        WHERE (f.follower_id = ?1 AND f.followee_id = ?2)
		                           OR (f.follower_id = ?2 AND f.followee_id = ?1))`, a, b).Scan(&one)
	if errors.Is(err, sql.ErrNoRows) {
		return false, nil
	}
	if err != nil {
		return false, err
	}
	return true, nil
}

// HasConversation reports whether any messages already exist between the two
// users, regardless of current follow status. Used so a conversation that
// predates an unfollow can still be read (and its unread badge cleared) —
// CanMessage separately still blocks sending a *new* message once neither
// side follows the other.
func (s *MessageService) HasConversation(a, b int64) (bool, error) {
	var one int
	err := s.db.QueryRow(
		`SELECT 1 FROM private_messages
		 WHERE (sender_id = ? AND recipient_id = ?) OR (sender_id = ? AND recipient_id = ?)
		 LIMIT 1`, a, b, b, a,
	).Scan(&one)
	if errors.Is(err, sql.ErrNoRows) {
		return false, nil
	}
	if err != nil {
		return false, err
	}
	return true, nil
}

// SendPrivate persists one message with the follow check inside the INSERT.
// INSERT ... SELECT ... WHERE EXISTS leaves no window between checking and
// writing, so unfollowing mid-conversation cannot race a message through.
func (s *MessageService) SendPrivate(senderID, recipientID int64, content string) (int64, time.Time, error) {
	createdAt := time.Now().UTC()
	res, err := s.db.Exec(
		`INSERT INTO private_messages (sender_id, recipient_id, content, created_at)
		 SELECT ?1, ?2, ?3, ?4 WHERE `+canSendSQL,
		senderID, recipientID, content, createdAt,
	)
	if err != nil {
		return 0, time.Time{}, err
	}
	if n, _ := res.RowsAffected(); n == 0 {
		return 0, time.Time{}, ErrNotEligible
	}
	id, err := res.LastInsertId()
	if err != nil {
		return 0, time.Time{}, err
	}
	return id, createdAt, nil
}

// SendGroup persists one room message with the membership check inside the
// INSERT, for the same reason.
func (s *MessageService) SendGroup(senderID, groupID int64, content string) (int64, time.Time, error) {
	createdAt := time.Now().UTC()
	res, err := s.db.Exec(
		`INSERT INTO group_messages (group_id, sender_id, content, created_at)
		 SELECT ?, ?, ?, ? WHERE EXISTS (
		     SELECT 1 FROM group_members WHERE group_id = ? AND user_id = ?)`,
		groupID, senderID, content, createdAt, groupID, senderID,
	)
	if err != nil {
		return 0, time.Time{}, err
	}
	if n, _ := res.RowsAffected(); n == 0 {
		return 0, time.Time{}, ErrNotGroupMember
	}
	id, err := res.LastInsertId()
	if err != nil {
		return 0, time.Time{}, err
	}
	return id, createdAt, nil
}

// PrivateHistory returns one page of a two-way conversation, newest first.
// The viewer must be one of the two participants, enforced in the WHERE.
func (s *MessageService) PrivateHistory(viewerID, otherID, before int64, limit int) (models.Page[models.Message], error) {
	if limit <= 0 || limit > 100 {
		limit = 50
	}

	query := `SELECT m.id, m.sender_id, m.recipient_id, m.content, m.created_at,
	                 u.first_name, u.last_name, u.nickname, u.avatar_path,
	                 m.read_at, m.delivered_at
		FROM private_messages m JOIN users u ON u.id = m.sender_id
		WHERE ((m.sender_id = ?1 AND m.recipient_id = ?2)
		    OR (m.sender_id = ?2 AND m.recipient_id = ?1))`
	args := []any{viewerID, otherID}

	if before > 0 {
		query += ` AND m.id < ?`
		args = append(args, before)
	}
	query += ` ORDER BY m.id DESC LIMIT ?`
	args = append(args, limit)

	page, err := s.queryMessages(query, args, limit, false)
	if err != nil {
		return page, err
	}

	// The green ticks need both sides to keep read receipts on. When they do
	// not, the viewer's own messages go out without a read time at all: what
	// the page never learns, it cannot show. Their own unread state — the
	// other side's messages — is untouched, since that is only about them.
	//
	// Done here rather than in SQL on purpose: wrapping read_at in a CASE
	// loses the column's declared type, and the driver then hands back a
	// string where a time is expected.
	shared, err := s.receiptsShared(viewerID, otherID)
	if err != nil {
		return page, err
	}
	if !shared {
		for i := range page.Items {
			if page.Items[i].Sender.ID == viewerID {
				page.Items[i].ReadAt = nil
			}
		}
	}
	return page, nil
}

// receiptsShared reports whether both of them keep read receipts on. Mirrors
// UserService.ReceiptsShared; kept here so the history query stays one call.
func (s *MessageService) receiptsShared(a, b int64) (bool, error) {
	var both bool
	// COALESCE for the same reason as UserService.ReceiptsShared: a missing
	// user yields NULL, and NULL will not scan into a bool.
	err := s.db.QueryRow(
		`SELECT COALESCE((SELECT read_receipts FROM users WHERE id = ?1), 0)
		    AND COALESCE((SELECT read_receipts FROM users WHERE id = ?2), 0)`, a, b).Scan(&both)
	if errors.Is(err, sql.ErrNoRows) {
		return false, nil
	}
	return both, err
}

// GroupHistory returns one page of a room's messages, newest first.
// Membership is the caller's check.
func (s *MessageService) GroupHistory(groupID, before int64, limit int) (models.Page[models.Message], error) {
	if limit <= 0 || limit > 100 {
		limit = 50
	}

	query := `SELECT m.id, m.sender_id, m.group_id, m.content, m.created_at,
	                 u.first_name, u.last_name, u.nickname, u.avatar_path, NULL, NULL
		FROM group_messages m JOIN users u ON u.id = m.sender_id
		WHERE m.group_id = ?`
	args := []any{groupID}

	if before > 0 {
		query += ` AND m.id < ?`
		args = append(args, before)
	}
	query += ` ORDER BY m.id DESC LIMIT ?`
	args = append(args, limit)

	return s.queryMessages(query, args, limit, true)
}

// queryMessages runs either history query; the third selected column is the
// recipient for private messages and the group for room messages.
func (s *MessageService) queryMessages(query string, args []any, limit int, isGroup bool) (models.Page[models.Message], error) {
	rows, err := s.db.Query(query, args...)
	if err != nil {
		return models.Page[models.Message]{}, err
	}
	defer rows.Close()

	page := models.Page[models.Message]{Items: []models.Message{}}
	for rows.Next() {
		var (
			m           models.Message
			other       int64
			readAt      sql.NullTime
			deliveredAt sql.NullTime
		)
		if err := rows.Scan(&m.ID, &m.Sender.ID, &other, &m.Content, &m.CreatedAt,
			&m.Sender.FirstName, &m.Sender.LastName, &m.Sender.Nickname, &m.Sender.AvatarPath,
			&readAt, &deliveredAt); err != nil {
			return models.Page[models.Message]{}, err
		}
		if readAt.Valid {
			t := readAt.Time
			m.ReadAt = &t
		}
		if deliveredAt.Valid {
			t := deliveredAt.Time
			m.DeliveredAt = &t
		}
		if isGroup {
			m.GroupID = &other
		} else {
			m.RecipientID = &other
		}
		page.Items = append(page.Items, m)
	}
	if err := rows.Err(); err != nil {
		return models.Page[models.Message]{}, err
	}
	if len(page.Items) == limit {
		last := page.Items[len(page.Items)-1].ID
		page.NextBefore = &last
	}
	return page, nil
}

// Conversations lists everyone the viewer has exchanged private messages with,
// most recent first, with the last message and the unread count.
func (s *MessageService) Conversations(viewerID int64) ([]models.ConversationSummary, error) {
	// partners collapses both directions into one column; the outer query then
	// picks each partner's newest message by max(id).
	rows, err := s.db.Query(
		`WITH partners AS (
		     SELECT CASE WHEN sender_id = ?1 THEN recipient_id ELSE sender_id END AS other_id,
		            id, sender_id, content, created_at
		     FROM private_messages
		     WHERE sender_id = ?1 OR recipient_id = ?1
		 )
		 SELECT p.other_id, p.id, p.sender_id, p.content, p.created_at,
		        u.first_name, u.last_name, u.nickname, u.avatar_path,
		        (SELECT COUNT(*) FROM private_messages m
		         WHERE m.sender_id = p.other_id AND m.recipient_id = ?1 AND m.read_at IS NULL)
		 FROM partners p
		 JOIN users u ON u.id = p.other_id
		 WHERE p.id = (SELECT MAX(id) FROM partners p2 WHERE p2.other_id = p.other_id)
		 ORDER BY p.id DESC`, viewerID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	out := []models.ConversationSummary{}
	for rows.Next() {
		var (
			c        models.ConversationSummary
			last     models.LastMessage
			senderID int64
		)
		if err := rows.Scan(&c.User.ID, &last.ID, &senderID, &last.Content, &last.CreatedAt,
			&c.User.FirstName, &c.User.LastName, &c.User.Nickname, &c.User.AvatarPath,
			&c.UnreadCount); err != nil {
			return nil, err
		}
		last.FromMe = senderID == viewerID
		c.LastMessage = &last
		out = append(out, c)
	}
	return out, rows.Err()
}

// MarkConversationRead clears the unread flag on messages sent to the viewer
// by one other user, and returns the ids it flipped so the sender can be told
// exactly which messages were seen. Scoped to recipient_id so nobody can mark
// another person's messages read.
func (s *MessageService) MarkConversationRead(viewerID, otherID int64) ([]int64, time.Time, error) {
	readAt := time.Now().UTC()
	rows, err := s.db.Query(
		`UPDATE private_messages SET read_at = ?
		 WHERE recipient_id = ? AND sender_id = ? AND read_at IS NULL
		 RETURNING id`,
		readAt, viewerID, otherID)
	if err != nil {
		return nil, readAt, err
	}
	defer rows.Close()
	ids := []int64{}
	for rows.Next() {
		var id int64
		if err := rows.Scan(&id); err != nil {
			return nil, readAt, err
		}
		ids = append(ids, id)
	}
	return ids, readAt, rows.Err()
}

// Contacts lists everyone the viewer is connected to (either follows the
// other), with the last message and unread count when there is history.
// People with a conversation come first, newest first; the rest
// alphabetically.
//
// Everyone you have a conversation with is listed too, even when neither of
// you follows the other any more, so old conversations stay reachable.
// can_message is the live answer for each row — the contact's own message
// setting decides it, so a listed contact can still be read-only.
func (s *MessageService) Contacts(viewerID int64) ([]models.ChatContact, error) {
	rows, err := s.db.Query(
		`WITH eligible AS (
		     SELECT followee_id AS uid FROM followers WHERE follower_id = ?1
		     UNION
		     SELECT follower_id FROM followers WHERE followee_id = ?1
		 ),
		 talked AS (
		     SELECT CASE WHEN sender_id = ?1 THEN recipient_id ELSE sender_id END AS uid
		     FROM private_messages
		     WHERE sender_id = ?1 OR recipient_id = ?1
		 ),
		 everyone AS (
		     SELECT uid FROM eligible
		     UNION
		     SELECT uid FROM talked
		 )
		 SELECT u.id, u.first_name, u.last_name, u.nickname, u.avatar_path,
		        m.id, m.sender_id, m.content, m.created_at,
		        (SELECT COUNT(*) FROM private_messages x
		         WHERE x.sender_id = u.id AND x.recipient_id = ?1 AND x.read_at IS NULL),
		        `+canSendExpr("?1", "u.id")+`
		 FROM everyone e
		 JOIN users u ON u.id = e.uid
		 LEFT JOIN private_messages m ON m.id = (
		     SELECT MAX(id) FROM private_messages p
		     WHERE (p.sender_id = ?1 AND p.recipient_id = u.id)
		        OR (p.sender_id = u.id AND p.recipient_id = ?1))
		 ORDER BY m.id IS NULL, m.id DESC, u.first_name COLLATE NOCASE, u.last_name COLLATE NOCASE`,
		viewerID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	out := []models.ChatContact{}
	for rows.Next() {
		var (
			c         models.ChatContact
			msgID     sql.NullInt64
			senderID  sql.NullInt64
			content   sql.NullString
			createdAt sql.NullTime
		)
		if err := rows.Scan(&c.User.ID, &c.User.FirstName, &c.User.LastName, &c.User.Nickname,
			&c.User.AvatarPath, &msgID, &senderID, &content, &createdAt, &c.UnreadCount,
			&c.CanMessage); err != nil {
			return nil, err
		}
		if msgID.Valid {
			c.LastMessage = &models.LastMessage{
				ID: msgID.Int64, Content: content.String, CreatedAt: createdAt.Time,
				FromMe: senderID.Int64 == viewerID,
			}
		}
		out = append(out, c)
	}
	return out, rows.Err()
}
