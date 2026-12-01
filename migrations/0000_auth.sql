-- ============================================
-- LIGHTFRAME — Tables Better Auth (comptes, sessions)
--
-- Première migration : 0002 ajoute une colonne à `user`, la table doit donc
-- exister avant. Schéma identique à celui des instances déjà en service
-- (colonne `twoFactorEnabled` exceptée, ajoutée par 0002).
-- ============================================

CREATE TABLE IF NOT EXISTS user (
  id            TEXT PRIMARY KEY,
  name          TEXT,
  email         TEXT UNIQUE NOT NULL,
  emailVerified INTEGER DEFAULT 0,
  image         TEXT,
  createdAt     TEXT DEFAULT (datetime('now')),
  updatedAt     TEXT DEFAULT (datetime('now')),
  plan          TEXT DEFAULT 'free'
);

CREATE TABLE IF NOT EXISTS session (
  id        TEXT PRIMARY KEY,
  expiresAt TEXT NOT NULL,
  token     TEXT UNIQUE NOT NULL,
  createdAt TEXT DEFAULT (datetime('now')),
  updatedAt TEXT DEFAULT (datetime('now')),
  ipAddress TEXT,
  userAgent TEXT,
  userId    TEXT NOT NULL REFERENCES user(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS account (
  id                    TEXT PRIMARY KEY,
  accountId             TEXT NOT NULL,
  providerId            TEXT NOT NULL,
  userId                TEXT NOT NULL REFERENCES user(id) ON DELETE CASCADE,
  accessToken           TEXT,
  refreshToken          TEXT,
  idToken               TEXT,
  accessTokenExpiresAt  TEXT,
  refreshTokenExpiresAt TEXT,
  scope                 TEXT,
  password              TEXT,
  createdAt             TEXT DEFAULT (datetime('now')),
  updatedAt             TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS verification (
  id         TEXT PRIMARY KEY,
  identifier TEXT NOT NULL,
  value      TEXT NOT NULL,
  expiresAt  TEXT NOT NULL,
  createdAt  TEXT DEFAULT (datetime('now')),
  updatedAt  TEXT DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_session_user ON session(userId);
CREATE INDEX IF NOT EXISTS idx_account_user ON account(userId);
CREATE INDEX IF NOT EXISTS idx_verification_identifier ON verification(identifier);
