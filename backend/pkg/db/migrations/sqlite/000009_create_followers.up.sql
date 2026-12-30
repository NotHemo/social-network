-- Phase 2 (Person 1: followers)

-- An accepted follow. A pending one lives in follow_requests until answered.
CREATE TABLE followers (
    follower_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    followee_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (follower_id, followee_id),
    CHECK (follower_id <> followee_id)
);

-- "who follows me" is as common as "who do I follow", and the primary key
-- only covers the second.
CREATE INDEX idx_followers_followee_id ON followers(followee_id);

CREATE TABLE follow_requests (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    requester_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    target_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    status       TEXT NOT NULL DEFAULT 'pending'
                 CHECK (status IN ('pending', 'accepted', 'declined')),
    created_at   DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    responded_at DATETIME,
    CHECK (requester_id <> target_id)
);

-- One pending request per pair, but a declined one does not block asking again.
CREATE UNIQUE INDEX idx_follow_requests_pending
    ON follow_requests(requester_id, target_id) WHERE status = 'pending';

CREATE INDEX idx_follow_requests_target_id ON follow_requests(target_id);
