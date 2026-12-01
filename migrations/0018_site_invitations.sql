-- ============================================
-- LIGHTFRAME — Invitations à rejoindre un site
--
-- Une personne sans compte reçoit un lien à usage unique (7 jours) qui lui
-- permet de créer son compte, alors que l'inscription libre est fermée sur une
-- instance d'un seul site. Seule l'empreinte SHA-256 du jeton est conservée.
-- ============================================

CREATE TABLE IF NOT EXISTS site_invitations (
  id          TEXT PRIMARY KEY,
  site_id     TEXT NOT NULL,
  email       TEXT NOT NULL,
  role        TEXT NOT NULL CHECK (role IN ('admin','editor','author')),
  token_hash  TEXT NOT NULL UNIQUE,
  invited_by  TEXT NOT NULL,
  created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  expires_at  TEXT NOT NULL,
  accepted_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_site_invitations_site ON site_invitations(site_id, email);
