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

CREATE INDEX IF NOT EXISTS idx_submissions_status ON submissions(status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_submissions_published ON submissions(status, published_at DESC);
CREATE INDEX IF NOT EXISTS idx_submissions_slug ON submissions(slug);
CREATE INDEX IF NOT EXISTS idx_submissions_author ON submissions(author_id, status);
CREATE INDEX IF NOT EXISTS idx_submissions_email ON submissions(email);
CREATE INDEX IF NOT EXISTS idx_submissions_referral ON submissions(referral_source);
CREATE INDEX IF NOT EXISTS idx_submissions_pending_reminder ON submissions(status, reminder_sent_at, created_at);
