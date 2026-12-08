-- ============================================
-- LIGHTFRAME — Présence en direct dans l'administration d'un site
--
-- assistant_site_grants.last_*  = dernière activité de chaque assistant IA sur le site : quand,
--                                 quoi (read, edit, publish) et sur quelle page. Affichée dans
--                                 « Ensemble » et dans « Connecter une IA ».
-- site_messages                 = messages courts échangés entre les membres du site, gardés 7 jours.
-- site_presence                 = qui a l'administration du site ouverte, quand l'instance n'a pas
--                                 de salle temps réel (Durable Object) : chaque onglet s'y signale.
--
-- Migration additive : trois colonnes ajoutées, deux tables créées, rien n'est modifié.
-- ============================================

ALTER TABLE assistant_site_grants ADD COLUMN last_used_at TEXT;
ALTER TABLE assistant_site_grants ADD COLUMN last_action TEXT;
ALTER TABLE assistant_site_grants ADD COLUMN last_page_id TEXT;

CREATE TABLE IF NOT EXISTS site_messages (
  id TEXT PRIMARY KEY,
  site_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  name TEXT NOT NULL,
  body TEXT NOT NULL,
  -- Comptes mentionnés, en JSON (liste d'identifiants).
  mentions TEXT NOT NULL DEFAULT '[]',
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_site_messages_site ON site_messages (site_id, created_at);

CREATE TABLE IF NOT EXISTS site_presence (
  site_id TEXT NOT NULL,
  client_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  name TEXT NOT NULL,
  path TEXT NOT NULL,
  label TEXT NOT NULL,
  idle INTEGER NOT NULL DEFAULT 0,
  seen_at TEXT NOT NULL,
  PRIMARY KEY (site_id, client_id)
);
