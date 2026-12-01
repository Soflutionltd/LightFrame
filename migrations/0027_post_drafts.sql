-- ============================================
-- LIGHTFRAME — Brouillon et versions des articles
--
-- posts.draft    = modifications d'un article en ligne pas encore publiées (JSON : titre, adresse,
--                  texte, chapô, image, catégorie, étiquettes). NULL : rien en attente. Le site
--                  public lit toujours les colonnes de l'article, jamais le brouillon.
-- posts.revision = compteur des écritures : une écriture partie d'une révision périmée est
--                  refusée, deux personnes ne s'écrasent plus.
-- post_versions  = état en ligne gardé avant chaque mise à jour ou restauration.
-- ============================================

ALTER TABLE posts ADD COLUMN draft TEXT;
ALTER TABLE posts ADD COLUMN revision INTEGER NOT NULL DEFAULT 0;

CREATE TABLE IF NOT EXISTS post_versions (
  id         TEXT PRIMARY KEY,
  post_id    TEXT NOT NULL,
  site_id    TEXT NOT NULL,
  snapshot   TEXT NOT NULL,
  kind       TEXT NOT NULL CHECK (kind IN ('publish', 'restore')),
  created_by TEXT,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_post_versions_post ON post_versions (post_id, created_at);
