-- Phase 2 (Person 2: posts) — adds 'friends' to posts.privacy: visible only to
-- people the author follows who also follow the author back.
--
-- SQLite cannot change a CHECK constraint in place, so the table is rebuilt.
-- Careful: migrations run inside a transaction with foreign keys ON (they
-- cannot be switched off there), and dropping posts would cascade-delete every
-- comment and allow-list row. Those rows are set aside first and restored,
-- with their ids, once the rebuilt table has taken the old name.

CREATE TABLE posts_rebuild (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    author_id  INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    group_id   INTEGER REFERENCES groups(id) ON DELETE CASCADE,
    content    TEXT NOT NULL,
    image_path TEXT,
    privacy    TEXT NOT NULL DEFAULT 'public'
               CHECK (privacy IN ('public', 'almost_private', 'private', 'friends')),
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    category   TEXT NOT NULL DEFAULT 'general'
);

INSERT INTO posts_rebuild (id, author_id, group_id, content, image_path, privacy, created_at, category)
SELECT id, author_id, group_id, content, image_path, privacy, created_at, category FROM posts;

CREATE TABLE comments_keep AS SELECT id, post_id, author_id, content, image_path, created_at FROM comments;
CREATE TABLE post_allowed_users_keep AS SELECT post_id, user_id FROM post_allowed_users;

DROP TABLE posts;
ALTER TABLE posts_rebuild RENAME TO posts;

INSERT INTO comments (id, post_id, author_id, content, image_path, created_at)
SELECT id, post_id, author_id, content, image_path, created_at FROM comments_keep;
INSERT INTO post_allowed_users (post_id, user_id)
SELECT post_id, user_id FROM post_allowed_users_keep;

DROP TABLE comments_keep;
DROP TABLE post_allowed_users_keep;

CREATE INDEX idx_posts_author_id ON posts(author_id, created_at);
CREATE INDEX idx_posts_group_id ON posts(group_id, created_at);
CREATE INDEX idx_posts_category ON posts(category);
