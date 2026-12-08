-- ============================================
-- LIGHTFRAME — Transfert du rôle de super administrateur (propriétaire du site, `sites.user_id`)
--
-- Le super administrateur ne se modifie ni ne se retire. Il ne change que par cette procédure,
-- vérifiée des deux côtés :
--   1. le super administrateur en place la lance : nom du site retapé, mot de passe, code de double
--      authentification, puis code reçu à son adresse e-mail (`owner_code`) ;
--   2. le remplaçant désigné reçoit un lien (`successor`) : il crée son compte ou se connecte, avec la
--      double authentification, puis confirme par un code reçu à son adresse et un code de double
--      authentification. Le rôle passe alors chez lui (`done`).
-- Annulable à tout moment avant la fin (`cancelled`), par l'ancien titulaire ou le lien de son e-mail.
-- Codes et liens rangés seulement en empreinte SHA-256. Une demande expire au bout de 7 jours ;
-- trois codes faux l'annulent.
-- Logique : src/lib/server/super-admin-transfer.ts. Migration additive.
-- ============================================

CREATE TABLE IF NOT EXISTS super_admin_transfers (
  id                TEXT PRIMARY KEY,
  site_id           TEXT NOT NULL,
  from_user_id      TEXT NOT NULL,
  to_email          TEXT NOT NULL,
  -- 1 : l'ancien titulaire redevient administrateur ; 0 : il perd tout accès au site.
  keep_previous     INTEGER NOT NULL DEFAULT 1 CHECK (keep_previous IN (0, 1)),
  status            TEXT NOT NULL CHECK (status IN ('owner_code', 'successor', 'done', 'cancelled')),
  code_hash         TEXT,
  code_expires_at   TEXT,
  failures          INTEGER NOT NULL DEFAULT 0,
  token_hash        TEXT UNIQUE,
  cancel_hash       TEXT UNIQUE,
  created_at        TEXT NOT NULL,
  expires_at        TEXT NOT NULL,
  closed_at         TEXT
);

CREATE INDEX IF NOT EXISTS idx_super_admin_transfers_site ON super_admin_transfers(site_id, status);
