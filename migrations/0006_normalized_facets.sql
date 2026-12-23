-- Migration 0006: Normalized genre & publication join tables for indexed constellation
-- and publication queries (eliminates full-table scans on submissions).
-- Additive and backward-compatible: genres_json and rejected_by_json remain intact.

CREATE TABLE IF NOT EXISTS submission_genres (
  submission_id TEXT NOT NULL,
  genre_name TEXT NOT NULL,
  genre_slug TEXT NOT NULL,
  PRIMARY KEY (submission_id, genre_slug)
);

CREATE INDEX IF NOT EXISTS idx_submission_genres_slug
  ON submission_genres(genre_slug, submission_id);

CREATE TABLE IF NOT EXISTS submission_publications (
  submission_id TEXT NOT NULL,
  pub_name TEXT NOT NULL,
  pub_slug TEXT NOT NULL,
  PRIMARY KEY (submission_id, pub_slug)
);

CREATE INDEX IF NOT EXISTS idx_submission_publications_slug
  ON submission_publications(pub_slug, submission_id);
