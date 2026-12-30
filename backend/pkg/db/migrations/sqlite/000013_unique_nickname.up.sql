-- Phase 2 (Person 2: registration hardening) — nicknames must be unique.
-- Partial + LOWER() so the column stays optional (many rows may be NULL)
-- and "Shadow" cannot be taken twice under different casing.

CREATE UNIQUE INDEX idx_users_nickname_unique
    ON users(LOWER(nickname))
    WHERE nickname IS NOT NULL AND nickname <> '';
