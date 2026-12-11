-- LIGHTFRAME — Journal d'erreurs intégré par site (serveur, navigateur, satellites).
-- Permet à l'administrateur et à son assistant IA (site_errors_list) de diagnostiquer et corriger
-- rapidement les anomalies sans outil externe obligatoire.

CREATE TABLE IF NOT EXISTS site_errors (
  id TEXT PRIMARY KEY,
  site_id TEXT NOT NULL,
  fingerprint TEXT NOT NULL,
  source TEXT NOT NULL DEFAULT 'server',
  level TEXT NOT NULL DEFAULT 'error',
  status_code INTEGER,
  path TEXT NOT NULL DEFAULT '/',
  message TEXT NOT NULL,
  stack TEXT,
  context TEXT,
  occurrences INTEGER NOT NULL DEFAULT 1,
  resolved_at TEXT,
  first_seen_at TEXT NOT NULL,
  last_seen_at TEXT NOT NULL,
  UNIQUE(site_id, fingerprint)
);

CREATE INDEX IF NOT EXISTS idx_site_errors_site_open
  ON site_errors (site_id, resolved_at, last_seen_at DESC);
