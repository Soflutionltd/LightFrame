-- ============================================
-- LIGHTFRAME — Rôles par site
--
-- owner  : tout, y compris supprimer le site
-- admin  : réglages du site, styles, clés d'API
-- editor : publie et supprime les contenus, menus
-- author : crée et modifie les brouillons, envoie des médias
--
-- `sites.user_id` reste le propriétaire de référence : chaque site existant
-- reçoit ici sa ligne `owner`.
-- ============================================

CREATE TABLE IF NOT EXISTS site_members (
  id         TEXT PRIMARY KEY,
  site_id    TEXT NOT NULL,
  user_id    TEXT NOT NULL,
  role       TEXT NOT NULL CHECK (role IN ('owner','admin','editor','author')),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE(site_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_site_members_user ON site_members(user_id);

INSERT OR IGNORE INTO site_members (id, site_id, user_id, role)
SELECT lower(hex(randomblob(16))), id, user_id, 'owner' FROM sites;
