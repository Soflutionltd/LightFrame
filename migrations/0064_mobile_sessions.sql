-- LIGHTFRAME — Mobile companion app pairing codes and device sessions (AUTH_DB / D1)
-- Additive migration: stores only SHA-256 hashes of pairing codes, access tokens and refresh tokens.

CREATE TABLE IF NOT EXISTS mobile_pairings (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  code_hash TEXT NOT NULL UNIQUE,
  expires_at TEXT NOT NULL,
  used_at TEXT,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_mobile_pairings_user_expires
  ON mobile_pairings(user_id, expires_at);

CREATE TABLE IF NOT EXISTS mobile_sessions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  device_name TEXT NOT NULL,
  platform TEXT NOT NULL DEFAULT 'other',
  app_version TEXT,
  access_token_hash TEXT NOT NULL UNIQUE,
  access_expires_at TEXT NOT NULL,
  refresh_token_hash TEXT NOT NULL UNIQUE,
  refresh_expires_at TEXT NOT NULL,
  previous_refresh_hash TEXT,
  push_token TEXT,
  push_prefs TEXT NOT NULL DEFAULT '{}',
  last_used_at TEXT,
  revoked_at TEXT,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_mobile_sessions_user_active
  ON mobile_sessions(user_id, revoked_at);

CREATE INDEX IF NOT EXISTS idx_mobile_sessions_prev_refresh
  ON mobile_sessions(previous_refresh_hash);
