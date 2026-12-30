-- Phase 2: each user decides who may send them a private message.
--
-- 'connected' is the project's own rule (at least one of you follows the
-- other), so every existing account keeps working exactly as before;
-- 'followers' and 'friends' are stricter, 'open' lets anyone write.
-- The value is checked in Go (services.ValidMessagePrivacy) because SQLite
-- cannot add a CHECK constraint to an existing table.
ALTER TABLE users ADD COLUMN message_privacy TEXT NOT NULL DEFAULT 'connected';
