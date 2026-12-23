-- Automatically bump site_meta.data_version whenever public-facing D1 tables change.
-- This ensures any D1 mutation (whether via /admin/ or direct SQL in D1 Studio/Wrangler)
-- immediately invalidates edge caches across all Cloudflare PoPs and forces browser ETag refresh.

CREATE TABLE IF NOT EXISTS site_meta (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

INSERT OR IGNORE INTO site_meta (key, value) VALUES ('data_version', '1');

CREATE TRIGGER IF NOT EXISTS trg_submissions_cache_v_ins
AFTER INSERT ON submissions
WHEN NEW.status IN ('published', 'delisted')
BEGIN
  INSERT OR REPLACE INTO site_meta (key, value)
  VALUES (
    'data_version',
    CAST(COALESCE((SELECT CAST(value AS INTEGER) FROM site_meta WHERE key = 'data_version'), 0) + 1 AS TEXT)
  );
END;

CREATE TRIGGER IF NOT EXISTS trg_submissions_cache_v_upd
AFTER UPDATE ON submissions
WHEN OLD.status IN ('published', 'delisted') OR NEW.status IN ('published', 'delisted')
BEGIN
  INSERT OR REPLACE INTO site_meta (key, value)
  VALUES (
    'data_version',
    CAST(COALESCE((SELECT CAST(value AS INTEGER) FROM site_meta WHERE key = 'data_version'), 0) + 1 AS TEXT)
  );
END;

CREATE TRIGGER IF NOT EXISTS trg_submissions_cache_v_del
AFTER DELETE ON submissions
WHEN OLD.status IN ('published', 'delisted')
BEGIN
  INSERT OR REPLACE INTO site_meta (key, value)
  VALUES (
    'data_version',
    CAST(COALESCE((SELECT CAST(value AS INTEGER) FROM site_meta WHERE key = 'data_version'), 0) + 1 AS TEXT)
  );
END;

CREATE TRIGGER IF NOT EXISTS trg_authors_cache_v_ins
AFTER INSERT ON authors
BEGIN
  INSERT OR REPLACE INTO site_meta (key, value)
  VALUES (
    'data_version',
    CAST(COALESCE((SELECT CAST(value AS INTEGER) FROM site_meta WHERE key = 'data_version'), 0) + 1 AS TEXT)
  );
END;

CREATE TRIGGER IF NOT EXISTS trg_authors_cache_v_upd
AFTER UPDATE ON authors
BEGIN
  INSERT OR REPLACE INTO site_meta (key, value)
  VALUES (
    'data_version',
    CAST(COALESCE((SELECT CAST(value AS INTEGER) FROM site_meta WHERE key = 'data_version'), 0) + 1 AS TEXT)
  );
END;

CREATE TRIGGER IF NOT EXISTS trg_authors_cache_v_del
AFTER DELETE ON authors
BEGIN
  INSERT OR REPLACE INTO site_meta (key, value)
  VALUES (
    'data_version',
    CAST(COALESCE((SELECT CAST(value AS INTEGER) FROM site_meta WHERE key = 'data_version'), 0) + 1 AS TEXT)
  );
END;

CREATE TRIGGER IF NOT EXISTS trg_publications_cache_v_ins
AFTER INSERT ON publications
BEGIN
  INSERT OR REPLACE INTO site_meta (key, value)
  VALUES (
    'data_version',
    CAST(COALESCE((SELECT CAST(value AS INTEGER) FROM site_meta WHERE key = 'data_version'), 0) + 1 AS TEXT)
  );
END;

CREATE TRIGGER IF NOT EXISTS trg_publications_cache_v_upd
AFTER UPDATE ON publications
BEGIN
  INSERT OR REPLACE INTO site_meta (key, value)
  VALUES (
    'data_version',
    CAST(COALESCE((SELECT CAST(value AS INTEGER) FROM site_meta WHERE key = 'data_version'), 0) + 1 AS TEXT)
  );
END;

CREATE TRIGGER IF NOT EXISTS trg_publications_cache_v_del
AFTER DELETE ON publications
BEGIN
  INSERT OR REPLACE INTO site_meta (key, value)
  VALUES (
    'data_version',
    CAST(COALESCE((SELECT CAST(value AS INTEGER) FROM site_meta WHERE key = 'data_version'), 0) + 1 AS TEXT)
  );
END;
