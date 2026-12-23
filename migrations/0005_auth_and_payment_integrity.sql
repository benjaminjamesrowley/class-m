-- Migration 0005: Admin auth hardening (rate limiting) & payment integrity (zero double-charge guarantees)
-- Additive and backward-compatible: safe to apply before Worker cutover and safe across Worker rollbacks.

ALTER TABLE submissions ADD COLUMN client_draft_id TEXT NOT NULL DEFAULT '';
ALTER TABLE submissions ADD COLUMN submission_fingerprint TEXT NOT NULL DEFAULT '';
ALTER TABLE submissions ADD COLUMN stripe_payment_intent_id TEXT NOT NULL DEFAULT '';
ALTER TABLE submissions ADD COLUMN amount_paid_cents INTEGER NOT NULL DEFAULT 0;
ALTER TABLE submissions ADD COLUMN currency TEXT NOT NULL DEFAULT 'usd';
ALTER TABLE submissions ADD COLUMN payment_status_detail TEXT NOT NULL DEFAULT '';
ALTER TABLE submissions ADD COLUMN checkout_lock_until TEXT;
ALTER TABLE submissions ADD COLUMN checkout_attempt_count INTEGER NOT NULL DEFAULT 0;

CREATE INDEX IF NOT EXISTS idx_submissions_payment_intent
  ON submissions(stripe_payment_intent_id);

-- Enforce at-most-one active submission per client draft or exact content fingerprint
-- (empty string excluded so legacy rows never conflict; declined/delisted excluded so authors may resubmit if appropriate).
CREATE UNIQUE INDEX IF NOT EXISTS idx_submissions_active_draft_id
  ON submissions(client_draft_id)
  WHERE client_draft_id != '' AND status IN ('pending_payment', 'paid', 'published');

CREATE UNIQUE INDEX IF NOT EXISTS idx_submissions_active_fingerprint
  ON submissions(submission_fingerprint)
  WHERE submission_fingerprint != '' AND status IN ('pending_payment', 'paid', 'published');

-- Complete ledger of every Stripe Checkout Session ever created for a submission.
-- Guarantees at most ONE open session at a time, prevents double charges on retry/resume,
-- allows cron to reconcile missed webhooks before cleanup, and tracks automatic duplicate refunds.
CREATE TABLE IF NOT EXISTS submission_checkout_sessions (
  session_id TEXT PRIMARY KEY,
  submission_id TEXT NOT NULL,
  attempt_number INTEGER NOT NULL DEFAULT 1,
  status TEXT NOT NULL DEFAULT 'open', -- open | complete | expired | paid | refunded_duplicate | refunded_orphan | refund_failed
  payment_intent_id TEXT NOT NULL DEFAULT '',
  amount_cents INTEGER NOT NULL DEFAULT 0,
  currency TEXT NOT NULL DEFAULT 'usd',
  checkout_url TEXT NOT NULL DEFAULT '',
  expires_at TEXT,
  refund_id TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_checkout_sessions_submission
  ON submission_checkout_sessions(submission_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_checkout_sessions_pi
  ON submission_checkout_sessions(payment_intent_id);

-- Global D1-backed failed-auth rate limiting (keyed by SHA-256 hash of client IP, never raw IP).
CREATE TABLE IF NOT EXISTS admin_auth_rate_limits (
  ip_hash TEXT PRIMARY KEY,
  failed_attempts INTEGER NOT NULL DEFAULT 0,
  first_failed_at TEXT NOT NULL DEFAULT (datetime('now')),
  locked_until TEXT,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
