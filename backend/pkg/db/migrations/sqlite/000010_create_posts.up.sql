-- Phase 2 (Person 1: posts)

-- One posts table for both feed posts and group posts. group_id IS NULL means
-- a normal post and privacy applies; otherwise membership decides and privacy
-- is ignored.
CREATE TABLE posts (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    author_id  INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    group_id   INTEGER REFERENCES groups(id) ON DELETE CASCADE,
    content    TEXT NOT NULL,
    image_path TEXT,
    privacy    TEXT NOT NULL DEFAULT 'public'
               CHECK (privacy IN ('public', 'almost_private', 'private')),
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX idx_posts_author_id ON posts(author_id, created_at);
CREATE INDEX idx_posts_group_id ON posts(group_id, created_at);

-- Only used by privacy = 'private': the named subset of the author's followers.
CREATE TABLE post_allowed_users (
    post_id INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    PRIMARY KEY (post_id, user_id)
);

CREATE INDEX idx_post_allowed_users_user_id ON post_allowed_users(user_id);
