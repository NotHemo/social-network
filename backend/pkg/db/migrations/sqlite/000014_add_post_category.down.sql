DROP INDEX IF EXISTS idx_posts_category;

ALTER TABLE posts DROP COLUMN category;
