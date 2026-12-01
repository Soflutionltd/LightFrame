-- ============================================
-- LIGHTFRAME — Sauvegardes complètes du site
--
-- backup_settings = réglages par site : fréquence, nombre de sauvegardes gardées, destinations.
--                   s3_secret est chiffré (AES-GCM, clé dérivée du secret de l'instance) :
--                   la valeur en clair n'est jamais stockée ni renvoyée au navigateur.
-- backup_runs     = une sauvegarde ou une restauration, avancée par étapes : `phase` et `cursor`
--                   disent où reprendre quand une exécution s'arrête avant la fin.
-- ============================================

CREATE TABLE IF NOT EXISTS backup_settings (
  site_id          TEXT PRIMARY KEY,
  frequency        TEXT NOT NULL DEFAULT 'off' CHECK (frequency IN ('off', 'daily', 'weekly')),
  keep_count       INTEGER NOT NULL DEFAULT 7 CHECK (keep_count BETWEEN 1 AND 90),
  r2_enabled       INTEGER NOT NULL DEFAULT 1,
  s3_enabled       INTEGER NOT NULL DEFAULT 0,
  s3_endpoint      TEXT NOT NULL DEFAULT '',
  s3_region        TEXT NOT NULL DEFAULT '',
  s3_bucket        TEXT NOT NULL DEFAULT '',
  s3_prefix        TEXT NOT NULL DEFAULT '',
  s3_access_key_id TEXT NOT NULL DEFAULT '',
  s3_secret        TEXT NOT NULL DEFAULT '',
  notify_email     TEXT NOT NULL DEFAULT '',
  updated_at       TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS backup_runs (
  id          TEXT PRIMARY KEY,
  site_id     TEXT NOT NULL,
  kind        TEXT NOT NULL CHECK (kind IN ('backup', 'restore')),
  target      TEXT NOT NULL CHECK (target IN ('r2', 's3')),
  source      TEXT NOT NULL CHECK (source IN ('manual', 'schedule', 'pre-restore', 'upload')),
  snapshot_id TEXT NOT NULL,
  state       TEXT NOT NULL DEFAULT 'running' CHECK (state IN ('running', 'done', 'failed')),
  phase       TEXT NOT NULL,
  cursor      TEXT NOT NULL DEFAULT '{}',
  files_total INTEGER NOT NULL DEFAULT 0,
  files_done  INTEGER NOT NULL DEFAULT 0,
  bytes_total INTEGER NOT NULL DEFAULT 0,
  error       TEXT,
  created_by  TEXT,
  started_at  TEXT NOT NULL,
  updated_at  TEXT NOT NULL,
  finished_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_backup_runs_site ON backup_runs (site_id, started_at DESC);
CREATE INDEX IF NOT EXISTS idx_backup_runs_state ON backup_runs (state);
