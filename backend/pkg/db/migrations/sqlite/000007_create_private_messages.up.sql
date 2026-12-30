-- Phase 1 (Person 2: private chat)

-- content is TEXT and SQLite stores UTF-8, so emoji need no special handling.
-- read_at is NULL until read, which is what the unread count reads.
CREATE TABLE private_messages (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    sender_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    recipient_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    content      TEXT NOT NULL,
    read_at      DATETIME NULL,
    created_at   DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- One conversation is two directions, so both orderings get an index.
CREATE INDEX idx_private_messages_outbound
    ON private_messages(sender_id, recipient_id, created_at);

CREATE INDEX idx_private_messages_inbound
    ON private_messages(recipient_id, sender_id, created_at);

-- Unread count per recipient.
CREATE INDEX idx_private_messages_unread
    ON private_messages(recipient_id, read_at);