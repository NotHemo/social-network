// Phase 2 (Person 2: group membership gate)

package services

import (
	"database/sql"
	"errors"
	"strings"
	"time"

	"social-network/backend/models"
)

// VisibleGroupPostsSQL is the published feed predicate. Person 1 splices it
// into their posts query so group filtering happens in SQL, not in Go.
//
// Binds one parameter: the viewer's user ID. Expects posts aliased as p.
const VisibleGroupPostsSQL = `
	(p.group_id IS NULL
	 OR EXISTS (SELECT 1 FROM group_members gm
	            WHERE gm.group_id = p.group_id AND gm.user_id = ?))`

type GroupService struct {
	db *sql.DB
}

func NewGroupService(db *sql.DB) *GroupService {
	return &GroupService{db: db}
}

// IsMember is the single-object check: may this user post here, create an
// event here, join this room. For list queries use VisibleGroupPostsSQL.
func (s *GroupService) IsMember(userID, groupID int64) (bool, error) {
	var one int
	err := s.db.QueryRow(
		`SELECT 1 FROM group_members WHERE group_id = ? AND user_id = ?`,
		groupID, userID,
	).Scan(&one)
	if err == sql.ErrNoRows {
		return false, nil
	}
	if err != nil {
		return false, err
	}
	return true, nil
}

var (
	ErrGroupNotFound  = errors.New("group not found")
	ErrNotGroupMember = errors.New("not a group member")
	ErrInviteNotFound = errors.New("invitation not found")
	ErrAlreadyMember  = errors.New("already a group member")
	ErrCreatorLeave   = errors.New("the creator cannot leave their own group")
	ErrNotGroupOwner  = errors.New("only the creator can edit this group")
)

// GroupCategories is the closed set the API accepts. Kept in code, not a
// table: it is a fixed vocabulary, not user data.
var GroupCategories = []string{"general", "gaming", "study", "sports", "music", "art", "tech"}

// NormalizeCategory folds anything unrecognised onto the default, so a bad
// value is never stored and never has to be handled on read.
func NormalizeCategory(c string) string {
	for _, known := range GroupCategories {
		if c == known {
			return c
		}
	}
	return "general"
}

const groupColumns = `
	g.id, g.title, g.description, g.category, g.created_at,
	u.id, u.first_name, u.last_name, u.nickname, u.avatar_path,
	(SELECT COUNT(*) FROM group_members gm WHERE gm.group_id = g.id)`

// Create makes the group and enrolls the creator as a member in the same
// transaction, so membership is one question with one answer everywhere else.
func (s *GroupService) Create(creatorID int64, title, description, category string) (int64, error) {
	tx, err := s.db.Begin()
	if err != nil {
		return 0, err
	}
	defer tx.Rollback()

	now := time.Now().UTC()
	res, err := tx.Exec(
		`INSERT INTO groups (creator_id, title, description, category, created_at, updated_at)
		 VALUES (?, ?, ?, ?, ?, ?)`,
		creatorID, title, description, NormalizeCategory(category), now, now,
	)
	if err != nil {
		return 0, err
	}
	id, err := res.LastInsertId()
	if err != nil {
		return 0, err
	}
	if _, err := tx.Exec(
		`INSERT INTO group_members (group_id, user_id, joined_at) VALUES (?, ?, ?)`,
		id, creatorID, now,
	); err != nil {
		return 0, err
	}
	return id, tx.Commit()
}

// Update edits the group's own fields. The creator check rides along in the
// WHERE clause, so a non-owner changes nothing rather than being told what
// they may not do.
func (s *GroupService) Update(creatorID, groupID int64, title, description, category string) error {
	res, err := s.db.Exec(
		`UPDATE groups SET title = ?, description = ?, category = ?, updated_at = ?
		 WHERE id = ? AND creator_id = ?`,
		title, description, NormalizeCategory(category), time.Now().UTC(), groupID, creatorID,
	)
	if err != nil {
		return err
	}
	n, err := res.RowsAffected()
	if err != nil {
		return err
	}
	if n > 0 {
		return nil
	}
	// Nothing changed: say which of the two reasons it was.
	found, err := s.exists(`SELECT 1 FROM groups WHERE id = ?`, groupID)
	if err != nil {
		return err
	}
	if !found {
		return ErrGroupNotFound
	}
	return ErrNotGroupOwner
}

// Delete removes the group and, through ON DELETE CASCADE, its members,
// invitations, join requests, events and their RSVPs, group messages, and
// group posts with their comments. Foreign keys are enabled on the
// connection (see pkg/db/sqlite), so the database does that cleanup.
//
// The creator check rides in the WHERE clause, so a non-owner deletes
// nothing rather than being told what they may not touch.
func (s *GroupService) Delete(creatorID, groupID int64) error {
	res, err := s.db.Exec(
		`DELETE FROM groups WHERE id = ? AND creator_id = ?`, groupID, creatorID,
	)
	if err != nil {
		return err
	}
	n, err := res.RowsAffected()
	if err != nil {
		return err
	}
	if n > 0 {
		return nil
	}
	found, err := s.exists(`SELECT 1 FROM groups WHERE id = ?`, groupID)
	if err != nil {
		return err
	}
	if !found {
		return ErrGroupNotFound
	}
	return ErrNotGroupOwner
}

// Browse lists every group, newest first, each carrying the viewer's state.
func (s *GroupService) Browse(viewerID, before int64, limit int, category string) (models.Page[models.Group], error) {
	if limit <= 0 || limit > 100 {
		limit = 50
	}

	query := `SELECT ` + groupColumns + `
		FROM groups g JOIN users u ON u.id = g.creator_id`
	args := []any{}
	where := []string{}
	if before > 0 {
		where = append(where, `g.id < ?`)
		args = append(args, before)
	}
	// Empty means "every category" - the filter is optional, not a default.
	if category != "" {
		where = append(where, `g.category = ?`)
		args = append(args, NormalizeCategory(category))
	}
	if len(where) > 0 {
		query += ` WHERE ` + strings.Join(where, ` AND `)
	}
	query += ` ORDER BY g.id DESC LIMIT ?`
	args = append(args, limit)

	rows, err := s.db.Query(query, args...)
	if err != nil {
		return models.Page[models.Group]{}, err
	}
	defer rows.Close()

	page := models.Page[models.Group]{Items: []models.Group{}}
	for rows.Next() {
		g, err := scanGroup(rows)
		if err != nil {
			return models.Page[models.Group]{}, err
		}
		page.Items = append(page.Items, g)
	}
	if err := rows.Err(); err != nil {
		return models.Page[models.Group]{}, err
	}

	for i := range page.Items {
		state, err := s.ViewerState(viewerID, page.Items[i].ID)
		if err != nil {
			return models.Page[models.Group]{}, err
		}
		page.Items[i].ViewerState = state
	}
	if len(page.Items) == limit {
		last := page.Items[len(page.Items)-1].ID
		page.NextBefore = &last
	}
	return page, nil
}

// Search finds groups by title or description, title matches first and the
// newest first among those. The viewer's state comes out of the same query
// (ViewerState's rule, in SQL) rather than a lookup per result.
func (s *GroupService) Search(viewerID int64, text string, limit int) ([]models.Group, error) {
	if limit <= 0 || limit > 20 {
		limit = 5
	}
	like := likeContains(text)
	rows, err := s.db.Query(`SELECT `+groupColumns+`,
		CASE
		  WHEN g.creator_id = ?2 THEN 'creator'
		  WHEN EXISTS (SELECT 1 FROM group_members gm
		               WHERE gm.group_id = g.id AND gm.user_id = ?2) THEN 'member'
		  WHEN EXISTS (SELECT 1 FROM group_invitations gi
		               WHERE gi.group_id = g.id AND gi.invitee_id = ?2 AND gi.status = 'pending') THEN 'invited'
		  WHEN EXISTS (SELECT 1 FROM group_requests gr
		               WHERE gr.group_id = g.id AND gr.user_id = ?2 AND gr.status = 'pending') THEN 'requested'
		  ELSE 'none'
		END
		FROM groups g JOIN users u ON u.id = g.creator_id
		WHERE g.title LIKE ?1 ESCAPE '\' OR g.description LIKE ?1 ESCAPE '\'
		ORDER BY (g.title LIKE ?1 ESCAPE '\') DESC, g.id DESC
		LIMIT ?3`, like, viewerID, limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	out := []models.Group{}
	for rows.Next() {
		var g models.Group
		if err := rows.Scan(&g.ID, &g.Title, &g.Description, &g.Category, &g.CreatedAt,
			&g.Creator.ID, &g.Creator.FirstName, &g.Creator.LastName,
			&g.Creator.Nickname, &g.Creator.AvatarPath, &g.MemberCount, &g.ViewerState); err != nil {
			return nil, err
		}
		out = append(out, g)
	}
	return out, rows.Err()
}

// GetByID returns the public projection of one group to any signed-in user.
func (s *GroupService) GetByID(viewerID, groupID int64) (models.Group, error) {
	row := s.db.QueryRow(`SELECT `+groupColumns+`
		FROM groups g JOIN users u ON u.id = g.creator_id
		WHERE g.id = ?`, groupID)

	g, err := scanGroup(row)
	if errors.Is(err, sql.ErrNoRows) {
		return models.Group{}, ErrGroupNotFound
	}
	if err != nil {
		return models.Group{}, err
	}
	g.ViewerState, err = s.ViewerState(viewerID, groupID)
	if err != nil {
		return models.Group{}, err
	}
	return g, nil
}

func scanGroup(sc scanner) (models.Group, error) {
	var g models.Group
	err := sc.Scan(&g.ID, &g.Title, &g.Description, &g.Category, &g.CreatedAt,
		&g.Creator.ID, &g.Creator.FirstName, &g.Creator.LastName,
		&g.Creator.Nickname, &g.Creator.AvatarPath, &g.MemberCount)
	return g, err
}

// ViewerState collapses creator, member, invited, requested and none into the
// single field the UI switches on.
func (s *GroupService) ViewerState(viewerID, groupID int64) (string, error) {
	var creatorID int64
	err := s.db.QueryRow(`SELECT creator_id FROM groups WHERE id = ?`, groupID).Scan(&creatorID)
	if errors.Is(err, sql.ErrNoRows) {
		return "", ErrGroupNotFound
	}
	if err != nil {
		return "", err
	}
	if creatorID == viewerID {
		return models.GroupViewerCreator, nil
	}

	member, err := s.IsMember(viewerID, groupID)
	if err != nil {
		return "", err
	}
	if member {
		return models.GroupViewerMember, nil
	}

	invited, err := s.exists(
		`SELECT 1 FROM group_invitations
		 WHERE group_id = ? AND invitee_id = ? AND status = 'pending'`, groupID, viewerID)
	if err != nil {
		return "", err
	}
	if invited {
		return models.GroupViewerInvited, nil
	}

	requested, err := s.exists(
		`SELECT 1 FROM group_requests
		 WHERE group_id = ? AND user_id = ? AND status = 'pending'`, groupID, viewerID)
	if err != nil {
		return "", err
	}
	if requested {
		return models.GroupViewerRequested, nil
	}
	return models.GroupViewerNone, nil
}

func (s *GroupService) exists(query string, args ...any) (bool, error) {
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

// Members returns the roster. The caller checks membership first.
func (s *GroupService) Members(groupID int64) ([]models.UserSummary, error) {
	rows, err := s.db.Query(
		`SELECT u.id, u.first_name, u.last_name, u.nickname, u.avatar_path
		 FROM group_members gm JOIN users u ON u.id = gm.user_id
		 WHERE gm.group_id = ? ORDER BY gm.joined_at`, groupID)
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

// MemberIDs is the recipient set for a broadcast or a group notification.
// Queried at send time and never cached, so someone who just left cannot
// receive the next message on a socket that is still open.
func (s *GroupService) MemberIDs(groupID int64) ([]int64, error) {
	rows, err := s.db.Query(`SELECT user_id FROM group_members WHERE group_id = ?`, groupID)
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

// Leave removes a member. The creator cannot leave, which keeps every group
// with exactly one person able to answer join requests.
func (s *GroupService) Leave(userID, groupID int64) error {
	var creatorID int64
	err := s.db.QueryRow(`SELECT creator_id FROM groups WHERE id = ?`, groupID).Scan(&creatorID)
	if errors.Is(err, sql.ErrNoRows) {
		return ErrGroupNotFound
	}
	if err != nil {
		return err
	}
	if creatorID == userID {
		return ErrCreatorLeave
	}

	res, err := s.db.Exec(
		`DELETE FROM group_members WHERE group_id = ? AND user_id = ?`, groupID, userID)
	if err != nil {
		return err
	}
	if n, _ := res.RowsAffected(); n == 0 {
		return ErrNotGroupMember
	}
	return nil
}

// Invite files an invitation. Any member may invite, per the spec. Returns 0
// when a pending invite exists already or the invitee is already a member.
func (s *GroupService) Invite(inviterID, groupID, inviteeID int64) (int64, error) {
	member, err := s.IsMember(inviterID, groupID)
	if err != nil {
		return 0, err
	}
	if !member {
		return 0, ErrNotGroupMember
	}

	inviteeExists, err := s.exists(`SELECT 1 FROM users WHERE id = ?`, inviteeID)
	if err != nil {
		return 0, err
	}
	if !inviteeExists {
		return 0, ErrUserNotFound
	}

	alreadyIn, err := s.IsMember(inviteeID, groupID)
	if err != nil {
		return 0, err
	}
	if alreadyIn {
		return 0, nil
	}

	pending, err := s.exists(
		`SELECT 1 FROM group_invitations
		 WHERE group_id = ? AND invitee_id = ? AND status = 'pending'`, groupID, inviteeID)
	if err != nil {
		return 0, err
	}
	if pending {
		return 0, nil
	}

	res, err := s.db.Exec(
		`INSERT INTO group_invitations (group_id, inviter_id, invitee_id, status, created_at)
		 VALUES (?, ?, ?, 'pending', ?)`,
		groupID, inviterID, inviteeID, time.Now().UTC(),
	)
	if err != nil {
		return 0, err
	}
	return res.LastInsertId()
}

// RequestJoin files a join request. Returns 0 when already a member or a
// request is already pending.
func (s *GroupService) RequestJoin(userID, groupID int64) (int64, error) {
	var creatorID int64
	err := s.db.QueryRow(`SELECT creator_id FROM groups WHERE id = ?`, groupID).Scan(&creatorID)
	if errors.Is(err, sql.ErrNoRows) {
		return 0, ErrGroupNotFound
	}
	if err != nil {
		return 0, err
	}

	member, err := s.IsMember(userID, groupID)
	if err != nil {
		return 0, err
	}
	if member {
		return 0, nil
	}

	pending, err := s.exists(
		`SELECT 1 FROM group_requests
		 WHERE group_id = ? AND user_id = ? AND status = 'pending'`, groupID, userID)
	if err != nil {
		return 0, err
	}
	if pending {
		return 0, nil
	}

	res, err := s.db.Exec(
		`INSERT INTO group_requests (group_id, user_id, status, created_at)
		 VALUES (?, ?, 'pending', ?)`,
		groupID, userID, time.Now().UTC(),
	)
	if err != nil {
		return 0, err
	}
	return res.LastInsertId()
}

// CreatorID addresses a join-request notification.
func (s *GroupService) CreatorID(groupID int64) (int64, error) {
	var id int64
	err := s.db.QueryRow(`SELECT creator_id FROM groups WHERE id = ?`, groupID).Scan(&id)
	if errors.Is(err, sql.ErrNoRows) {
		return 0, ErrGroupNotFound
	}
	return id, err
}

// Title denormalizes group_title into notification payloads.
func (s *GroupService) Title(groupID int64) (string, error) {
	var t string
	err := s.db.QueryRow(`SELECT title FROM groups WHERE id = ?`, groupID).Scan(&t)
	if errors.Is(err, sql.ErrNoRows) {
		return "", ErrGroupNotFound
	}
	return t, err
}

// InvitationsFor returns pending invitations addressed to a user.
func (s *GroupService) InvitationsFor(userID int64) ([]models.GroupInvitation, error) {
	rows, err := s.db.Query(
		`SELECT gi.id, gi.group_id, g.title, gi.status, gi.created_at,
		        u.id, u.first_name, u.last_name, u.nickname, u.avatar_path
		 FROM group_invitations gi
		 JOIN groups g ON g.id = gi.group_id
		 JOIN users u ON u.id = gi.inviter_id
		 WHERE gi.invitee_id = ? AND gi.status = 'pending'
		 ORDER BY gi.created_at DESC`, userID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	out := []models.GroupInvitation{}
	for rows.Next() {
		var gi models.GroupInvitation
		if err := rows.Scan(&gi.ID, &gi.GroupID, &gi.GroupTitle, &gi.Status, &gi.CreatedAt,
			&gi.Inviter.ID, &gi.Inviter.FirstName, &gi.Inviter.LastName,
			&gi.Inviter.Nickname, &gi.Inviter.AvatarPath); err != nil {
			return nil, err
		}
		out = append(out, gi)
	}
	return out, rows.Err()
}

// RequestsFor returns pending join requests for a group, creator only. A
// non-creator gets ErrGroupNotFound rather than a forbidden, so the response
// cannot confirm which groups exist or who runs them.
func (s *GroupService) RequestsFor(groupID, creatorID int64) ([]models.GroupRequest, error) {
	actual, err := s.CreatorID(groupID)
	if err != nil {
		return nil, err
	}
	if actual != creatorID {
		return nil, ErrGroupNotFound
	}

	rows, err := s.db.Query(
		`SELECT gr.id, gr.group_id, gr.status, gr.created_at,
		        u.id, u.first_name, u.last_name, u.nickname, u.avatar_path
		 FROM group_requests gr JOIN users u ON u.id = gr.user_id
		 WHERE gr.group_id = ? AND gr.status = 'pending'
		 ORDER BY gr.created_at DESC`, groupID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	out := []models.GroupRequest{}
	for rows.Next() {
		var gr models.GroupRequest
		if err := rows.Scan(&gr.ID, &gr.GroupID, &gr.Status, &gr.CreatedAt,
			&gr.Requester.ID, &gr.Requester.FirstName, &gr.Requester.LastName,
			&gr.Requester.Nickname, &gr.Requester.AvatarPath); err != nil {
			return nil, err
		}
		out = append(out, gr)
	}
	return out, rows.Err()
}

// RespondInvitation accepts or declines, scoped to the invitee so nobody can
// answer another user's invitation. Accepting writes the membership row in the
// same transaction, so a crash cannot leave an accepted invite with no member.
func (s *GroupService) RespondInvitation(inviteID, inviteeID int64, accept bool) (int64, error) {
	tx, err := s.db.Begin()
	if err != nil {
		return 0, err
	}
	defer tx.Rollback()

	var groupID int64
	var status string
	err = tx.QueryRow(
		`SELECT group_id, status FROM group_invitations
		 WHERE id = ? AND invitee_id = ?`,
		inviteID, inviteeID,
	).Scan(&groupID, &status)
	if errors.Is(err, sql.ErrNoRows) {
		return 0, ErrInviteNotFound
	}
	if err != nil {
		return 0, err
	}
	if err = checkAnswerable(tx, status, groupID, inviteeID); err != nil {
		return 0, err
	}

	if err = finishMembership(tx,
		`UPDATE group_invitations SET status = ?, responded_at = ? WHERE id = ?`,
		inviteID, groupID, inviteeID, accept); err != nil {
		return 0, err
	}
	return groupID, tx.Commit()
}

// RespondRequest accepts or rejects a join request. Only the group creator may
// answer, enforced by the join in the WHERE clause rather than a fetch-then-if.
func (s *GroupService) RespondRequest(requestID, creatorID int64, accept bool) (int64, error) {
	tx, err := s.db.Begin()
	if err != nil {
		return 0, err
	}
	defer tx.Rollback()

	var groupID, requesterID int64
	var status string
	err = tx.QueryRow(
		`SELECT gr.group_id, gr.user_id, gr.status FROM group_requests gr
		 JOIN groups g ON g.id = gr.group_id
		 WHERE gr.id = ? AND g.creator_id = ?`,
		requestID, creatorID,
	).Scan(&groupID, &requesterID, &status)
	if errors.Is(err, sql.ErrNoRows) {
		return 0, ErrInviteNotFound
	}
	if err != nil {
		return 0, err
	}
	if err = checkAnswerable(tx, status, groupID, requesterID); err != nil {
		return 0, err
	}

	if err = finishMembership(tx,
		`UPDATE group_requests SET status = ?, responded_at = ? WHERE id = ?`,
		requestID, groupID, requesterID, accept); err != nil {
		return 0, err
	}
	return groupID, tx.Commit()
}

// checkAnswerable decides whether an invitation or join request can still be
// answered. Someone can be invited and ask to join at the same time, and
// joining by either road settles the other, so an answer that arrives after
// they are already in gets ErrAlreadyMember rather than a silent success.
func checkAnswerable(tx *sql.Tx, status string, groupID, joinerID int64) error {
	var one int
	err := tx.QueryRow(
		`SELECT 1 FROM group_members WHERE group_id = ? AND user_id = ?`, groupID, joinerID,
	).Scan(&one)
	if err == nil {
		return ErrAlreadyMember
	}
	if !errors.Is(err, sql.ErrNoRows) {
		return err
	}
	if status != models.StatusPending {
		return ErrInviteNotFound
	}
	return nil
}

// finishMembership marks the row answered and, on accept, adds the member and
// settles any other invitation or request of theirs for the same group, so
// neither side is left holding a question that no longer needs an answer.
func finishMembership(tx *sql.Tx, update string, rowID, groupID, joinerID int64, accept bool) error {
	status := models.StatusDeclined
	if accept {
		status = models.StatusAccepted
	}
	now := time.Now().UTC()
	if _, err := tx.Exec(update, status, now, rowID); err != nil {
		return err
	}
	if !accept {
		return nil
	}
	if _, err := tx.Exec(
		`INSERT OR IGNORE INTO group_members (group_id, user_id, joined_at) VALUES (?, ?, ?)`,
		groupID, joinerID, now); err != nil {
		return err
	}
	if _, err := tx.Exec(
		`UPDATE group_invitations SET status = ?, responded_at = ?
		 WHERE group_id = ? AND invitee_id = ? AND status = 'pending'`,
		models.StatusAccepted, now, groupID, joinerID); err != nil {
		return err
	}
	_, err := tx.Exec(
		`UPDATE group_requests SET status = ?, responded_at = ?
		 WHERE group_id = ? AND user_id = ? AND status = 'pending'`,
		models.StatusAccepted, now, groupID, joinerID)
	return err
}
