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
  referral_source TEXT DEFAULT '',
  referral_detail TEXT DEFAULT '',
  promo_code TEXT DEFAULT '',
  stripe_session_id TEXT,
  published_url TEXT,
  status_reason TEXT DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  published_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_submissions_status ON submissions(status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_submissions_email ON submissions(email);
CREATE INDEX IF NOT EXISTS idx_submissions_referral ON submissions(referral_source);
