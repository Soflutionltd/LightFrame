-- ============================================
-- LIGHTFRAME — Contenu multilingue
--
-- Une page, un article, un menu ou les réglages d'un site gardent une seule version ; chaque
-- langue secondaire n'en remplace que les textes.
--
-- content_translations = un texte traduit : son emplacement (`key`, voir src/lib/content-i18n),
--                        l'empreinte de l'original traduit, son origine (machine ou personne)
--                        et s'il a été relu. Un texte corrigé à la main n'est jamais réécrit
--                        par la machine.
-- translation_slugs    = adresse d'une page ou d'un article dans une langue (/en/about).
-- translation_queue    = contenus publiés dont des textes restent à traduire.
-- translation_settings = moteur choisi par site, clé Google chiffrée, adresse MyMemory, plafonds.
-- translation_usage    = consommation par moteur et par période, pour rester dans le gratuit.
-- ============================================

CREATE TABLE IF NOT EXISTS content_translations (
  site_id     TEXT NOT NULL,
  owner_type  TEXT NOT NULL CHECK (owner_type IN ('page', 'post', 'menu', 'site')),
  owner_id    TEXT NOT NULL,
  lang        TEXT NOT NULL,
  key         TEXT NOT NULL,
  value       TEXT NOT NULL,
  source_hash TEXT NOT NULL,
  origin      TEXT NOT NULL CHECK (origin IN ('machine', 'human')),
  reviewed    INTEGER NOT NULL DEFAULT 0,
  updated_at  TEXT NOT NULL,
  PRIMARY KEY (owner_type, owner_id, lang, key)
);

CREATE INDEX IF NOT EXISTS idx_content_translations_site ON content_translations (site_id, lang, reviewed);

CREATE TABLE IF NOT EXISTS translation_slugs (
  site_id    TEXT NOT NULL,
  owner_type TEXT NOT NULL CHECK (owner_type IN ('page', 'post')),
  owner_id   TEXT NOT NULL,
  lang       TEXT NOT NULL,
  slug       TEXT NOT NULL,
  origin     TEXT NOT NULL CHECK (origin IN ('machine', 'human')),
  updated_at TEXT NOT NULL,
  PRIMARY KEY (owner_type, owner_id, lang),
  UNIQUE (site_id, owner_type, lang, slug)
);

CREATE TABLE IF NOT EXISTS translation_queue (
  site_id    TEXT NOT NULL,
  owner_type TEXT NOT NULL CHECK (owner_type IN ('page', 'post', 'menu', 'site')),
  owner_id   TEXT NOT NULL,
  queued_at  TEXT NOT NULL,
  attempts   INTEGER NOT NULL DEFAULT 0,
  last_error TEXT,
  PRIMARY KEY (owner_type, owner_id)
);

CREATE INDEX IF NOT EXISTS idx_translation_queue_site ON translation_queue (site_id, queued_at);

CREATE TABLE IF NOT EXISTS translation_settings (
  site_id         TEXT PRIMARY KEY,
  provider        TEXT NOT NULL DEFAULT 'auto' CHECK (provider IN ('auto', 'workers-ai', 'google', 'mymemory', 'off')),
  google_key      TEXT NOT NULL DEFAULT '',
  mymemory_email  TEXT NOT NULL DEFAULT '',
  excluded        TEXT NOT NULL DEFAULT '[]',
  updated_at      TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS translation_usage (
  scope  TEXT NOT NULL,
  period TEXT NOT NULL,
  units  REAL NOT NULL DEFAULT 0,
  PRIMARY KEY (scope, period)
);
