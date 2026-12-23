CREATE TABLE IF NOT EXISTS submissions (
  id TEXT PRIMARY KEY,
  status TEXT NOT NULL DEFAULT 'pending_payment', -- pending_payment | paid | published | declined | delisted
  title TEXT NOT NULL,
  slug TEXT NOT NULL,
  author_id TEXT NOT NULL,
  author_name TEXT NOT NULL,
  email TEXT NOT NULL,
  author_bio TEXT DEFAULT '',
  author_website TEXT DEFAULT '',
  genres_json TEXT NOT NULL,
  rejected_by_json TEXT NOT NULL,
  suggested_publications_json TEXT NOT NULL DEFAULT '[]',
  word_count INTEGER NOT NULL,
  markdown TEXT NOT NULL,
  rendered_html TEXT DEFAULT '',
  referral_source TEXT DEFAULT '',
  referral_detail TEXT DEFAULT '',
  promo_code TEXT DEFAULT '',
  stripe_session_id TEXT,
  stripe_payment_intent_id TEXT NOT NULL DEFAULT '',
  amount_paid_cents INTEGER NOT NULL DEFAULT 0,
  currency TEXT NOT NULL DEFAULT 'usd',
  payment_status_detail TEXT NOT NULL DEFAULT '',
  client_draft_id TEXT NOT NULL DEFAULT '',
  submission_fingerprint TEXT NOT NULL DEFAULT '',
  checkout_lock_until TEXT,
  checkout_attempt_count INTEGER NOT NULL DEFAULT 0,
  published_url TEXT,
  status_reason TEXT DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  published_at TEXT,
  reminder_sent_at TEXT
);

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
  active INTEGER NOT NULL DEFAULT 1,
  note TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS site_meta (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS submission_checkout_sessions (
  session_id TEXT PRIMARY KEY,
  submission_id TEXT NOT NULL,
  attempt_number INTEGER NOT NULL DEFAULT 1,
  status TEXT NOT NULL DEFAULT 'open',
  payment_intent_id TEXT NOT NULL DEFAULT '',
  amount_cents INTEGER NOT NULL DEFAULT 0,
  currency TEXT NOT NULL DEFAULT 'usd',
  checkout_url TEXT NOT NULL DEFAULT '',
  expires_at TEXT,
  refund_id TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS admin_auth_rate_limits (
  ip_hash TEXT PRIMARY KEY,
  failed_attempts INTEGER NOT NULL DEFAULT 0,
  first_failed_at TEXT NOT NULL DEFAULT (datetime('now')),
  locked_until TEXT,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS submission_genres (
  submission_id TEXT NOT NULL,
  genre_name TEXT NOT NULL,
  genre_slug TEXT NOT NULL,
  PRIMARY KEY (submission_id, genre_slug)
);

CREATE TABLE IF NOT EXISTS submission_publications (
  submission_id TEXT NOT NULL,
  pub_name TEXT NOT NULL,
  pub_slug TEXT NOT NULL,
  PRIMARY KEY (submission_id, pub_slug)
);

CREATE INDEX IF NOT EXISTS idx_submissions_status ON submissions(status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_submissions_published ON submissions(status, published_at DESC);
CREATE INDEX IF NOT EXISTS idx_submissions_slug ON submissions(slug);
CREATE INDEX IF NOT EXISTS idx_submissions_author ON submissions(author_id, status);
CREATE INDEX IF NOT EXISTS idx_submissions_email ON submissions(email);
CREATE INDEX IF NOT EXISTS idx_submissions_referral ON submissions(referral_source);
CREATE INDEX IF NOT EXISTS idx_submissions_pending_reminder ON submissions(status, reminder_sent_at, created_at);
CREATE INDEX IF NOT EXISTS idx_submissions_payment_intent ON submissions(stripe_payment_intent_id);
CREATE UNIQUE INDEX IF NOT EXISTS idx_submissions_active_draft_id
  ON submissions(client_draft_id)
  WHERE client_draft_id != '' AND status IN ('pending_payment', 'paid', 'published');
CREATE UNIQUE INDEX IF NOT EXISTS idx_submissions_active_fingerprint
  ON submissions(submission_fingerprint)
  WHERE submission_fingerprint != '' AND status IN ('pending_payment', 'paid', 'published');
CREATE INDEX IF NOT EXISTS idx_checkout_sessions_submission
  ON submission_checkout_sessions(submission_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_checkout_sessions_pi
  ON submission_checkout_sessions(payment_intent_id);
CREATE INDEX IF NOT EXISTS idx_submission_genres_slug
  ON submission_genres(genre_slug, submission_id);
CREATE INDEX IF NOT EXISTS idx_submission_publications_slug
  ON submission_publications(pub_slug, submission_id);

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
