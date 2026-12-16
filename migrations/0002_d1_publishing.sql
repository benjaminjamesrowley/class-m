-- Incremental migration for existing Class-M D1 databases moving from GitHub to D1 publishing.
-- Run once against an existing database:
--   npx wrangler d1 execute class-m-submissions --remote --file=./migrations/0002_d1_publishing.sql

ALTER TABLE submissions ADD COLUMN rendered_html TEXT DEFAULT '';

CREATE TABLE IF NOT EXISTS authors (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  bio_markdown TEXT DEFAULT '',
  bio_html TEXT DEFAULT '',
  website TEXT DEFAULT '',
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS publications (
  name TEXT PRIMARY KEY,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_submissions_published ON submissions(status, published_at DESC);
CREATE INDEX IF NOT EXISTS idx_submissions_slug ON submissions(slug);
CREATE INDEX IF NOT EXISTS idx_submissions_author ON submissions(author_id, status);
