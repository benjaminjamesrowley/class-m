-- Migration 0007: Fix SQLITE_CONSTRAINT_PRIMARYKEY on site_meta.key during UPSERTs.
--
-- In SQLite, when an outer statement uses `INSERT ... ON CONFLICT(...) DO UPDATE`
-- (e.g. upserting an existing author on story publish, or upserting an existing
-- publication during publish/rename/retire/consolidate), SQLite's trigger conflict
-- resolution rule overrides `INSERT OR REPLACE` inside fired `AFTER UPDATE`
-- triggers, causing `UNIQUE constraint failed: site_meta.key`.
--
-- Replacing `INSERT OR REPLACE` inside the triggers with an in-place `UPDATE`
-- keeps `site_meta.data_version` incrementing cleanly across all statements and
-- remains 100% backward-compatible with Worker rollbacks.

CREATE TABLE IF NOT EXISTS site_meta (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

INSERT OR IGNORE INTO site_meta (key, value) VALUES ('data_version', '1');

DROP TRIGGER IF EXISTS trg_submissions_cache_v_ins;
DROP TRIGGER IF EXISTS trg_submissions_cache_v_upd;
DROP TRIGGER IF EXISTS trg_submissions_cache_v_del;
DROP TRIGGER IF EXISTS trg_authors_cache_v_ins;
DROP TRIGGER IF EXISTS trg_authors_cache_v_upd;
DROP TRIGGER IF EXISTS trg_authors_cache_v_del;
DROP TRIGGER IF EXISTS trg_publications_cache_v_ins;
DROP TRIGGER IF EXISTS trg_publications_cache_v_upd;
DROP TRIGGER IF EXISTS trg_publications_cache_v_del;

CREATE TRIGGER trg_submissions_cache_v_ins
AFTER INSERT ON submissions
WHEN NEW.status IN ('published', 'delisted')
BEGIN
  UPDATE site_meta
  SET value = CAST(COALESCE(CAST(value AS INTEGER), 0) + 1 AS TEXT)
  WHERE key = 'data_version';
END;

CREATE TRIGGER trg_submissions_cache_v_upd
AFTER UPDATE ON submissions
WHEN OLD.status IN ('published', 'delisted') OR NEW.status IN ('published', 'delisted')
BEGIN
  UPDATE site_meta
  SET value = CAST(COALESCE(CAST(value AS INTEGER), 0) + 1 AS TEXT)
  WHERE key = 'data_version';
END;

CREATE TRIGGER trg_submissions_cache_v_del
AFTER DELETE ON submissions
WHEN OLD.status IN ('published', 'delisted')
BEGIN
  UPDATE site_meta
  SET value = CAST(COALESCE(CAST(value AS INTEGER), 0) + 1 AS TEXT)
  WHERE key = 'data_version';
END;

CREATE TRIGGER trg_authors_cache_v_ins
AFTER INSERT ON authors
BEGIN
  UPDATE site_meta
  SET value = CAST(COALESCE(CAST(value AS INTEGER), 0) + 1 AS TEXT)
  WHERE key = 'data_version';
END;

CREATE TRIGGER trg_authors_cache_v_upd
AFTER UPDATE ON authors
BEGIN
  UPDATE site_meta
  SET value = CAST(COALESCE(CAST(value AS INTEGER), 0) + 1 AS TEXT)
  WHERE key = 'data_version';
END;

CREATE TRIGGER trg_authors_cache_v_del
AFTER DELETE ON authors
BEGIN
  UPDATE site_meta
  SET value = CAST(COALESCE(CAST(value AS INTEGER), 0) + 1 AS TEXT)
  WHERE key = 'data_version';
END;

CREATE TRIGGER trg_publications_cache_v_ins
AFTER INSERT ON publications
BEGIN
  UPDATE site_meta
  SET value = CAST(COALESCE(CAST(value AS INTEGER), 0) + 1 AS TEXT)
  WHERE key = 'data_version';
END;

CREATE TRIGGER trg_publications_cache_v_upd
AFTER UPDATE ON publications
BEGIN
  UPDATE site_meta
  SET value = CAST(COALESCE(CAST(value AS INTEGER), 0) + 1 AS TEXT)
  WHERE key = 'data_version';
END;

CREATE TRIGGER trg_publications_cache_v_del
AFTER DELETE ON publications
BEGIN
  UPDATE site_meta
  SET value = CAST(COALESCE(CAST(value AS INTEGER), 0) + 1 AS TEXT)
  WHERE key = 'data_version';
END;
