-- Phase 2 (Person 2: groups) — category so the registry can be filtered.
-- Existing rows land on 'general', which is also the API's default.

ALTER TABLE groups ADD COLUMN category TEXT NOT NULL DEFAULT 'general';

CREATE INDEX idx_groups_category ON groups(category);
