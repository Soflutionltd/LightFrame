-- Vitesse, diagnostic maison : ce que le CMS relève lui-même dans le HTML rendu de chaque page,
-- sans navigateur ni service tiers. Une ligne par page, remplacée à chaque nouvelle analyse.
--
-- `issues` : un objet JSON par règle en défaut (code de la règle, ressources concernées). Le code
-- est mis en phrase à l'affichage, dans la langue de l'administrateur.

CREATE TABLE IF NOT EXISTS speed_scans (
  site_id      TEXT NOT NULL,
  path         TEXT NOT NULL,
  html_bytes   INTEGER NOT NULL,
  images       INTEGER NOT NULL,
  scripts      INTEGER NOT NULL,
  stylesheets  INTEGER NOT NULL,
  issue_count  INTEGER NOT NULL,
  issues       TEXT NOT NULL DEFAULT '[]',
  scanned_at   TEXT NOT NULL,
  PRIMARY KEY (site_id, path)
);
