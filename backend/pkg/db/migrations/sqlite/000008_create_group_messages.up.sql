-- Phase 1 (Person 2: group chat)

-- No read_at here: the brief only asks for unread state on private messages,
-- and per-member read state in a group would need its own table.
CREATE TABLE group_messages (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    group_id   INTEGER NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
    sender_id  INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    content    TEXT NOT NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- Reading a room's history in order is the only read path there is.
CREATE INDEX idx_group_messages_group_id ON group_messages(group_id, created_at);