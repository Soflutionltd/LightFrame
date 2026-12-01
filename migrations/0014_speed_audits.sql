-- Vitesse : analyses PageSpeed Insights d'une page publiée, en mobile et sur ordinateur.
--
-- Une ligne par analyse et par appareil. Les 30 dernières de chaque page et de chaque appareil
-- sont gardées pour la courbe d'évolution ; les plus anciennes sont effacées à l'enregistrement.

CREATE TABLE IF NOT EXISTS speed_audits (
  id                  TEXT PRIMARY KEY,
  site_id             TEXT NOT NULL,
  path                TEXT NOT NULL,
  strategy            TEXT NOT NULL CHECK (strategy IN ('mobile', 'desktop')),
  performance         INTEGER,
  accessibility       INTEGER,
  best_practices      INTEGER,
  seo                 INTEGER,
  metrics             TEXT NOT NULL DEFAULT '{}',
  advice              TEXT NOT NULL DEFAULT '[]',
  lighthouse_version  TEXT,
  created_at          TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_speed_audits_page ON speed_audits(site_id, path, strategy, created_at);
