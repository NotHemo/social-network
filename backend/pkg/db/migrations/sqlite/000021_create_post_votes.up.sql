-- Phase 2: up/down votes on a post, the way Reddit does them.
--
-- One row per person per post, so voting is idempotent: voting again with the
-- same value changes nothing, voting the other way flips that one row, and
-- taking a vote back deletes it. The score is the SUM of the values, which is
-- why they are stored as +1 and -1 rather than as a flag.
--
-- The primary key is (post_id, user_id) in that order: every read is "the
-- votes on this post", which the key's leading column already answers, and it
-- is also what stops one account voting twice.
CREATE TABLE post_votes (
    post_id    INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
    user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    value      INTEGER NOT NULL CHECK (value IN (-1, 1)),
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (post_id, user_id)
);

-- Deleting a user cascades through this table by user_id, which the primary
-- key cannot help with; without this index that becomes a full scan.
CREATE INDEX idx_post_votes_user ON post_votes(user_id);
