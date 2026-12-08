-- ============================================
-- LIGHTFRAME — Clés IA par fournisseur + sélection active étendue
--
-- Migration strictement additive (aucun DROP ni RENAME, compatible rollback) :
--  - site_ai_provider_keys : une clé chiffrée AES-GCM indépendante par fournisseur
--    (openrouter, anthropic, openai, gemini) + un indice masqué sûr (key_hint).
--  - site_ai_active : fournisseur et modèle actifs du site (incluant openrouter et gemini).
-- Les données existantes de site_ai_settings sont recopiées automatiquement.
-- ============================================

CREATE TABLE IF NOT EXISTS site_ai_provider_keys (
	site_id TEXT NOT NULL,
	provider TEXT NOT NULL CHECK (provider IN ('openrouter', 'anthropic', 'openai', 'gemini')),
	api_key_enc TEXT NOT NULL DEFAULT '',
	key_hint TEXT NOT NULL DEFAULT '',
	updated_at TEXT NOT NULL,
	PRIMARY KEY (site_id, provider)
);

CREATE TABLE IF NOT EXISTS site_ai_active (
	site_id TEXT PRIMARY KEY,
	provider TEXT NOT NULL DEFAULT 'workers-ai' CHECK (provider IN ('workers-ai', 'openrouter', 'anthropic', 'openai', 'gemini')),
	model TEXT NOT NULL DEFAULT '',
	updated_at TEXT NOT NULL
);

INSERT OR IGNORE INTO site_ai_active (site_id, provider, model, updated_at)
SELECT site_id, provider, model, updated_at
FROM site_ai_settings;

INSERT OR IGNORE INTO site_ai_provider_keys (site_id, provider, api_key_enc, key_hint, updated_at)
SELECT site_id, provider, api_key_enc, '', updated_at
FROM site_ai_settings
WHERE provider IN ('anthropic', 'openai') AND api_key_enc != '';
