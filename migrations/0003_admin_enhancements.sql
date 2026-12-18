-- Migration 0003: Admin enhancements
-- 1. Track 2-day reminder emails on unfinished (Not Submitted) drafts
-- 2. Support managing standard publications (active flag, optional explainer note) in D1
-- 3. Track one-time seed state in site_meta so deleting/renaming seed publications persists

ALTER TABLE submissions ADD COLUMN reminder_sent_at TEXT;

ALTER TABLE publications ADD COLUMN active INTEGER NOT NULL DEFAULT 1;
ALTER TABLE publications ADD COLUMN note TEXT NOT NULL DEFAULT '';
ALTER TABLE publications ADD COLUMN updated_at TEXT NOT NULL DEFAULT '';

CREATE TABLE IF NOT EXISTS site_meta (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_submissions_pending_reminder
  ON submissions(status, reminder_sent_at, created_at);
