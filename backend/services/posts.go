// Phase 2 (Person 1: posts)

package services

import (
	"database/sql"
	"errors"
	"time"

	"social-network/backend/models"
)

var (
	ErrPostNotFound = errors.New("post not found")
	ErrBadPrivacy   = errors.New("invalid privacy value")
)

// visiblePostsSQL is the whole visibility rule, evaluated in the WHERE clause
// against the viewer. Never fetch first and filter in Go: that returns short
// pages and leaks row counts.
//
// Phase 2 (Person 2: group membership gate) — the group half is the published
// const, so there is one definition of "may see this group's posts".
//
// Binds the viewer's ID six times, in this order: group membership, author,
// almost-private follower check, the two halves of the friends check, private
// allow-list.
const visiblePostsSQL = VisibleGroupPostsSQL + `
	AND (
		p.group_id IS NOT NULL
		OR p.author_id = ?
		OR p.privacy = 'public'
		OR (p.privacy = 'almost_private' AND EXISTS (
				SELECT 1 FROM followers f
				WHERE f.followee_id = p.author_id AND f.follower_id = ?))
		OR (p.privacy = 'friends'
			AND EXISTS (SELECT 1 FROM followers f
				WHERE f.followee_id = p.author_id AND f.follower_id = ?)
			AND EXISTS (SELECT 1 FROM followers f
				WHERE f.follower_id = p.author_id AND f.followee_id = ?))
		OR (p.privacy = 'private' AND EXISTS (
				SELECT 1 FROM post_allowed_users pa
				WHERE pa.post_id = p.id AND pa.user_id = ?))
	)`

// postColumns binds the viewer ONCE, for the reader's own vote, and it binds
// first: the select list comes before the WHERE clause, so that marker is
// argument one at every call site. The four callers all pass it ahead of
// everything else -- get this wrong and the scan fails loudly rather than
// quietly returning someone else's vote.
const postColumns = `
	p.id, p.author_id, p.group_id, p.title, p.content, p.image_path, p.privacy, p.category, p.created_at,
	(SELECT COUNT(*) FROM comments c WHERE c.post_id = p.id),
	(SELECT COALESCE(SUM(v.value), 0) FROM post_votes v WHERE v.post_id = p.id),
	(SELECT COALESCE(SUM(v.value), 0) FROM post_votes v WHERE v.post_id = p.id AND v.user_id = ?),
	u.first_name, u.last_name, u.nickname, u.avatar_path`

type PostService struct {
	db *sql.DB
}

func NewPostService(db *sql.DB) *PostService {
	return &PostService{db: db}
}

type NewPost struct {
	AuthorID  int64
	GroupID   *int64
	Title     string
	Content   string
	ImagePath *string
	Privacy   string
	// One of GroupCategories; anything else is stored as "general".
	Category string
	// AllowedUserIDs is only read when Privacy is "private".
	AllowedUserIDs []int64
}

// ErrUploadInUse rejects an image path that some other row already points at.
// Every legitimate attachment is a fresh 128-bit random name that the caller
// just uploaded, so a path that is already spoken for can only have been
// copied out of somebody else's post, comment or avatar.
var ErrUploadInUse = errors.New("upload already in use")

// uploadRefs counts the rows pointing at an upload. Three tables can, and the
// count has to cover all of them: this is what stands between "delete my post"
// and "delete the picture that is still on your profile".
func uploadRefs(db *sql.DB, path string) (int, error) {
	var refs int
	err := db.QueryRow(
		`SELECT (SELECT COUNT(*) FROM posts WHERE image_path = ?1)
		      + (SELECT COUNT(*) FROM comments WHERE image_path = ?1)
		      + (SELECT COUNT(*) FROM users WHERE avatar_path = ?1)`, path).Scan(&refs)
	return refs, err
}

// claimUpload refuses a path another row already owns. Called before an
// insert, so one account cannot hang its own post on another account's file --
// or, worse, delete that post later and take the file with it.
func claimUpload(db *sql.DB, path *string) error {
	if path == nil || *path == "" {
		return nil
	}
	refs, err := uploadRefs(db, *path)
	if err != nil {
		return err
	}
	if refs > 0 {
		return ErrUploadInUse
	}
	return nil
}

// unreferencedUploads keeps only the paths no row points at any more, and is
// the last thing to run before files are removed from disk. An error leaves
// the path out: an orphan on disk costs a few kilobytes, while deleting a file
// someone else is still showing cannot be undone.
func unreferencedUploads(db *sql.DB, paths []string) []string {
	out := make([]string, 0, len(paths))
	for _, path := range paths {
		if path == "" {
			continue
		}
		refs, err := uploadRefs(db, path)
		if err != nil || refs > 0 {
			continue
		}
		out = append(out, path)
	}
	return out
}

// Create writes the post and, for a private post, its allow-list. Membership
// for a group post is the caller's check, not this one's.
func (s *PostService) Create(p NewPost) (int64, error) {
	if err := claimUpload(s.db, p.ImagePath); err != nil {
		return 0, err
	}
	switch p.Privacy {
	case models.PrivacyPublic, models.PrivacyAlmostPrivate, models.PrivacyPrivate, models.PrivacyFriends:
	default:
		return 0, ErrBadPrivacy
	}

	tx, err := s.db.Begin()
	if err != nil {
		return 0, err
	}
	defer tx.Rollback()

	res, err := tx.Exec(
		`INSERT INTO posts (author_id, group_id, title, content, image_path, privacy, category, created_at)
		 VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
		p.AuthorID, p.GroupID, p.Title, p.Content, p.ImagePath, p.Privacy, NormalizeCategory(p.Category), time.Now().UTC(),
	)
	if err != nil {
		return 0, err
	}
	id, err := res.LastInsertId()
	if err != nil {
		return 0, err
	}

	if p.Privacy == models.PrivacyPrivate {
		// The spec says "the followers chosen by the creator", so the SELECT
		// filters the submitted IDs down to actual followers. A client that
		// posts arbitrary user IDs cannot widen its own audience.
		for _, uid := range p.AllowedUserIDs {
			if _, err := tx.Exec(
				`INSERT OR IGNORE INTO post_allowed_users (post_id, user_id)
				 SELECT ?, f.follower_id FROM followers f
				 WHERE f.followee_id = ? AND f.follower_id = ?`,
				id, p.AuthorID, uid,
			); err != nil {
				return 0, err
			}
		}
	}

	return id, tx.Commit()
}

// List returns one page of posts the viewer may see, newest first. groupID nil
// means the main feed (non-group posts only); set means that group's posts.
// An empty category means every category.
func (s *PostService) List(viewerID int64, groupID *int64, before int64, limit int, category string) (models.Page[models.Post], error) {
	if limit <= 0 || limit > 100 {
		limit = 50
	}

	// Only fixed SQL text is concatenated here; every value is still bound.
	query := `SELECT ` + postColumns + `
		FROM posts p JOIN users u ON u.id = p.author_id
		WHERE ` + visiblePostsSQL
	// Seven, not six: the first is the vote column in the select list.
	args := []any{viewerID, viewerID, viewerID, viewerID, viewerID, viewerID, viewerID}

	if groupID != nil {
		query += ` AND p.group_id = ?`
		args = append(args, *groupID)
	} else {
		query += ` AND p.group_id IS NULL`
	}
	if category != "" {
		query += ` AND p.category = ?`
		args = append(args, NormalizeCategory(category))
	}
	if before > 0 {
		query += ` AND p.id < ?`
		args = append(args, before)
	}
	query += ` ORDER BY p.id DESC LIMIT ?`
	args = append(args, limit)

	rows, err := s.db.Query(query, args...)
	if err != nil {
		return models.Page[models.Post]{}, err
	}
	defer rows.Close()

	page := models.Page[models.Post]{Items: []models.Post{}}
	for rows.Next() {
		post, err := scanPost(rows)
		if err != nil {
			return models.Page[models.Post]{}, err
		}
		page.Items = append(page.Items, post)
	}
	if err := rows.Err(); err != nil {
		return models.Page[models.Post]{}, err
	}

	// A full page implies there may be more; the last ID is the next cursor.
	if len(page.Items) == limit {
		last := page.Items[len(page.Items)-1].ID
		page.NextBefore = &last
	}
	return page, nil
}

// GetByID returns the post only if the viewer may see it. An invisible post is
// reported as not found, never as forbidden, so the response cannot be used to
// probe which post IDs exist.
func (s *PostService) GetByID(viewerID, postID int64) (models.Post, error) {
	query := `SELECT ` + postColumns + `
		FROM posts p JOIN users u ON u.id = p.author_id
		WHERE p.id = ? AND ` + visiblePostsSQL

	// viewerID first (the vote column), then the post, then the six the
	// visibility rule needs.
	row := s.db.QueryRow(query, viewerID, postID, viewerID, viewerID, viewerID, viewerID, viewerID, viewerID)
	post, err := scanPost(row)
	if errors.Is(err, sql.ErrNoRows) {
		return models.Post{}, ErrPostNotFound
	}
	if err != nil {
		return models.Post{}, err
	}
	return post, nil
}

// Delete removes a post, but only for its author; to anyone else it reports
// ErrPostNotFound, the same answer as for a post that does not exist. Its
// comments and private allow-list go with it (ON DELETE CASCADE). The image
// paths the post and its comments used are returned so the caller can clear
// the files; the rows are gone either way.
func (s *PostService) Delete(authorID, postID int64) ([]string, error) {
	tx, err := s.db.Begin()
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()

	rows, err := tx.Query(
		`SELECT p.image_path FROM posts p
		 WHERE p.id = ?1 AND p.author_id = ?2 AND COALESCE(p.image_path, '') <> ''
		 UNION ALL
		 SELECT c.image_path FROM comments c JOIN posts p ON p.id = c.post_id
		 WHERE p.id = ?1 AND p.author_id = ?2 AND COALESCE(c.image_path, '') <> ''`,
		postID, authorID,
	)
	if err != nil {
		return nil, err
	}
	var images []string
	for rows.Next() {
		var path string
		if err := rows.Scan(&path); err != nil {
			rows.Close()
			return nil, err
		}
		images = append(images, path)
	}
	if err := rows.Err(); err != nil {
		rows.Close()
		return nil, err
	}
	// Closed before the DELETE: the transaction holds a single connection.
	rows.Close()

	res, err := tx.Exec(`DELETE FROM posts WHERE id = ? AND author_id = ?`, postID, authorID)
	if err != nil {
		return nil, err
	}
	n, err := res.RowsAffected()
	if err != nil {
		return nil, err
	}
	if n == 0 {
		return nil, ErrPostNotFound
	}
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	// Filtered only after the commit, so the counts see the rows actually
	// gone. Anything still referenced stays on disk.
	return unreferencedUploads(s.db, images), nil
}

// SetVote records one person's vote on a post: 1 for up, -1 for down, 0 to
// take it back. Voting the other way flips the single row rather than adding
// another, so a score is always the sum of one vote per person.
//
// Whether the voter may see the post at all is the caller's check -- the
// handler loads it through the visibility query first, and a post you cannot
// see answers 404 there.
//
// It reports whether the vote actually changed. Repeating the same vote
// updates nothing (the upsert's WHERE skips it), so a double click or a
// retried request reads as "unchanged" and the caller notifies only once.
// Each branch is a single statement, so two racing identical requests cannot
// both report a change.
func (s *PostService) SetVote(viewerID, postID int64, value int) (bool, error) {
	var (
		res sql.Result
		err error
	)
	if value == 0 {
		res, err = s.db.Exec(`DELETE FROM post_votes WHERE post_id = ? AND user_id = ?`, postID, viewerID)
	} else {
		res, err = s.db.Exec(
			`INSERT INTO post_votes (post_id, user_id, value, created_at) VALUES (?, ?, ?, ?)
			 ON CONFLICT(post_id, user_id) DO UPDATE SET value = excluded.value, created_at = excluded.created_at
			 WHERE post_votes.value <> excluded.value`,
			postID, viewerID, value, time.Now().UTC(),
		)
	}
	if err != nil {
		return false, err
	}
	n, err := res.RowsAffected()
	if err != nil {
		return false, err
	}
	return n > 0, nil
}

// Search finds posts whose title or text mentions the query, among the posts the
// viewer may see (the feed's rule), newest first. Posts in the viewer's
// groups count too.
func (s *PostService) Search(viewerID int64, text string, limit int) ([]models.Post, error) {
	if limit <= 0 || limit > 20 {
		limit = 5
	}
	like := likeContains(text)
	rows, err := s.db.Query(`SELECT `+postColumns+`
		FROM posts p JOIN users u ON u.id = p.author_id
		WHERE `+visiblePostsSQL+`
		  AND (p.title LIKE ? ESCAPE '\' OR p.content LIKE ? ESCAPE '\')
		ORDER BY p.id DESC LIMIT ?`,
		viewerID, viewerID, viewerID, viewerID, viewerID, viewerID, viewerID, like, like, limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	out := []models.Post{}
	for rows.Next() {
		post, err := scanPost(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, post)
	}
	return out, rows.Err()
}

// scanner is satisfied by both *sql.Row and *sql.Rows.
type scanner interface {
	Scan(dest ...any) error
}

func scanPost(sc scanner) (models.Post, error) {
	var (
		p       models.Post
		groupID sql.NullInt64
	)
	err := sc.Scan(
		&p.ID, &p.Author.ID, &groupID, &p.Title, &p.Content, &p.ImagePath, &p.Privacy, &p.Category, &p.CreatedAt,
		&p.CommentCount, &p.Score, &p.ViewerVote,
		&p.Author.FirstName, &p.Author.LastName, &p.Author.Nickname, &p.Author.AvatarPath,
	)
	if err != nil {
		return models.Post{}, err
	}
	if groupID.Valid {
		p.GroupID = &groupID.Int64
	}
	return p, nil
}
