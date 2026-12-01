-- Référencement : redirections, adresses introuvables et indexation.
--
-- redirects       : une ancienne adresse renvoie vers la nouvelle (301 ou 302). Les redirections
--                   `auto` naissent quand l'adresse d'une page ou d'une œuvre en ligne change.
-- not_found_paths : adresses demandées qui ont répondu 404, pour proposer une redirection.
-- site_seo        : réglages d'indexation par site (clé IndexNow et dernier envoi).

CREATE TABLE IF NOT EXISTS redirects (
  id           TEXT PRIMARY KEY,
  site_id      TEXT NOT NULL,
  from_path    TEXT NOT NULL,
  to_path      TEXT NOT NULL,
  status_code  INTEGER NOT NULL DEFAULT 301 CHECK (status_code IN (301, 302)),
  source       TEXT NOT NULL DEFAULT 'manual' CHECK (source IN ('manual', 'auto')),
  hits         INTEGER NOT NULL DEFAULT 0,
  last_hit_at  TEXT,
  created_at   TEXT NOT NULL,
  UNIQUE (site_id, from_path)
);

CREATE INDEX IF NOT EXISTS idx_redirects_site_to ON redirects(site_id, to_path);

CREATE TABLE IF NOT EXISTS not_found_paths (
  site_id        TEXT NOT NULL,
  path           TEXT NOT NULL,
  hits           INTEGER NOT NULL DEFAULT 1,
  referrer       TEXT,
  first_seen_at  TEXT NOT NULL,
  last_seen_at   TEXT NOT NULL,
  PRIMARY KEY (site_id, path)
);

CREATE TABLE IF NOT EXISTS site_seo (
  site_id                 TEXT PRIMARY KEY,
  indexnow_key            TEXT,
  indexnow_last_sent_at   TEXT,
  indexnow_last_status    INTEGER,
  indexnow_last_count     INTEGER
);
