-- ============================================
-- LIGHTFRAME — Consignes du site et carnet de travail des assistants IA
--
-- Une nouvelle conversation d'assistant ne sait rien de la précédente. Deux mémoires rangées
-- dans le site lui évitent de tout faire répéter à la personne :
--
-- assistant_briefs : consignes permanentes du site (ton, règles de fond), écrites dans
--   l'administration par un administrateur. Une ligne par site. L'assistant les lit, ne les écrit pas.
-- assistant_notes  : carnet de travail, tenu par les assistants : ce qui a été décidé, fait, reste
--   à faire, ou attend une réponse. closed_at renseigné = note réglée. La personne le lit et
--   l'efface dans l'administration.
-- Migration additive.
-- ============================================
CREATE TABLE IF NOT EXISTS assistant_briefs (
  site_id TEXT PRIMARY KEY,
  brief TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  updated_by TEXT
);

CREATE TABLE IF NOT EXISTS assistant_notes (
  id TEXT PRIMARY KEY,
  site_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  body TEXT NOT NULL,
  created_at TEXT NOT NULL,
  created_by TEXT,
  closed_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_assistant_notes_site ON assistant_notes (site_id, created_at);
