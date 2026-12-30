-- Phase 2 (Person 2: posts) — category so the feed can be filtered, using
-- the same closed set as groups. Existing rows land on 'general', which is
-- also the API's default.

ALTER TABLE posts ADD COLUMN category TEXT NOT NULL DEFAULT 'general';

CREATE INDEX idx_posts_category ON posts(category);
