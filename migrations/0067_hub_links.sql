-- ============================================
-- LIGHTFRAME — Hub agency pairing, links & one-time SSO tickets
--
-- hub_pairings    : 10-minute one-time pairing codes created by an admin/owner of a site.
-- hub_links       : active agency Hub connections tied to a specific (site_id, user_id).
--                   If the linked user loses their admin/owner role, access stops immediately.
--                   pull token is stored hashed (SHA-256); push token is stored encrypted (AES-GCM).
-- hub_sso_tickets : 30-second single-use SSO tickets issued to open an admin session without passwords.
-- ============================================

CREATE TABLE IF NOT EXISTS hub_pairings (
  id         TEXT PRIMARY KEY,
  site_id    TEXT NOT NULL,
  user_id    TEXT NOT NULL,
  hub_label  TEXT NOT NULL DEFAULT '',
  allow_sso  INTEGER NOT NULL DEFAULT 1,
  code_hash  TEXT NOT NULL UNIQUE,
  expires_at TEXT NOT NULL,
  used_at    TEXT,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_hub_pairings_site_expires ON hub_pairings(site_id, expires_at);

CREATE TABLE IF NOT EXISTS hub_links (
  id              TEXT PRIMARY KEY,
  site_id         TEXT NOT NULL,
  user_id         TEXT NOT NULL,
  hub_name        TEXT NOT NULL,
  hub_origin      TEXT,
  token_hash      TEXT NOT NULL UNIQUE,
  push_secret_enc TEXT,
  allow_sso       INTEGER NOT NULL DEFAULT 1,
  last_seen_at    TEXT,
  last_pushed_at  TEXT,
  last_push_error TEXT,
  revoked_at      TEXT,
  created_at      TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_hub_links_site_active ON hub_links(site_id, revoked_at);
CREATE INDEX IF NOT EXISTS idx_hub_links_user_active ON hub_links(user_id, revoked_at);

CREATE TABLE IF NOT EXISTS hub_sso_tickets (
  id          TEXT PRIMARY KEY,
  link_id     TEXT NOT NULL,
  site_id     TEXT NOT NULL,
  user_id     TEXT NOT NULL,
  ticket_hash TEXT NOT NULL UNIQUE,
  expires_at  TEXT NOT NULL,
  used_at     TEXT,
  created_at  TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_hub_sso_tickets_expires ON hub_sso_tickets(expires_at);
