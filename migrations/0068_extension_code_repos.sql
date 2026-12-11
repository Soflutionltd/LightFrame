-- LIGHTFRAME — Couche B1 : dépôts Git d'extensions éditables par l'IA (branches brouillon + Preview + rollback)
-- Chaque site peut relier une extension satellite à son propre dépôt Git avec liste blanche de dossiers
-- et jeton scopé chiffré AES-GCM. Le cœur LightFrame reste strictement hors périmètre.

CREATE TABLE IF NOT EXISTS extension_code_repos (
  site_id TEXT NOT NULL,
  extension_key TEXT NOT NULL,
  provider TEXT NOT NULL DEFAULT 'github',
  repo_full_name TEXT NOT NULL,
  default_branch TEXT NOT NULL DEFAULT 'main',
  allowed_paths TEXT NOT NULL DEFAULT '["src/"]',
  preview_url_template TEXT,
  token_enc TEXT NOT NULL,
  token_hint TEXT NOT NULL DEFAULT '',
  updated_at TEXT NOT NULL,
  updated_by TEXT,
  PRIMARY KEY (site_id, extension_key)
);

CREATE TABLE IF NOT EXISTS extension_code_drafts (
  id TEXT PRIMARY KEY,
  site_id TEXT NOT NULL,
  extension_key TEXT NOT NULL,
  branch_name TEXT NOT NULL,
  pr_number INTEGER,
  pr_url TEXT,
  preview_url TEXT,
  summary TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'draft',
  base_sha TEXT,
  head_sha TEXT,
  merge_commit_sha TEXT,
  created_by TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_ext_code_drafts_site_ext
  ON extension_code_drafts (site_id, extension_key, updated_at DESC);
