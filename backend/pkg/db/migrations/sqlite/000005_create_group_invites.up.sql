-- Phase 1 (Person 2: groups)

-- Someone already in the group invites a user in.
CREATE TABLE group_invitations (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    group_id     INTEGER NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
    inviter_id   INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    invitee_id   INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    status       TEXT NOT NULL DEFAULT 'pending'
                 CHECK (status IN ('pending', 'accepted', 'declined')),
    created_at   DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    responded_at DATETIME
);

-- Partial index: one pending invite per user per group, but a declined invite
-- does not block inviting them again later.
CREATE UNIQUE INDEX idx_group_invitations_pending
    ON group_invitations(group_id, invitee_id) WHERE status = 'pending';

CREATE INDEX idx_group_invitations_invitee_id ON group_invitations(invitee_id);

-- An outsider asks to join; only the group creator answers.
CREATE TABLE group_requests (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    group_id     INTEGER NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
    user_id      INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    status       TEXT NOT NULL DEFAULT 'pending'
                 CHECK (status IN ('pending', 'accepted', 'declined')),
    created_at   DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    responded_at DATETIME
);

CREATE UNIQUE INDEX idx_group_requests_pending
    ON group_requests(group_id, user_id) WHERE status = 'pending';

CREATE INDEX idx_group_requests_user_id ON group_requests(user_id);