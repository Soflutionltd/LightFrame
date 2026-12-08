-- ============================================
-- LIGHTFRAME — Chat IA dans le constructeur + clé API par site (BYOK)
--
-- site_ai_settings : fournisseur choisi par le site (workers-ai, anthropic, openai), modèle
--   sélectionné ou saisi librement (ex. claude-opus-5-5, claude-fable-5-2), et clé API chiffrée
--   au repos par AES-GCM dérivé de BETTER_AUTH_SECRET (jamais renvoyée au navigateur).
-- page_chat_messages : historique des échanges par page et consommation de tokens.
-- ============================================

CREATE TABLE IF NOT EXISTS site_ai_settings (
	site_id TEXT PRIMARY KEY,
	provider TEXT NOT NULL DEFAULT 'workers-ai' CHECK (provider IN ('workers-ai', 'anthropic', 'openai')),
	model TEXT NOT NULL DEFAULT '',
	api_key_enc TEXT NOT NULL DEFAULT '',
	updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS page_chat_messages (
	id TEXT PRIMARY KEY,
	site_id TEXT NOT NULL,
	page_id TEXT NOT NULL,
	user_id TEXT NOT NULL,
	role TEXT NOT NULL CHECK (role IN ('user', 'assistant')),
	content TEXT NOT NULL,
	provider TEXT NOT NULL DEFAULT '',
	model TEXT NOT NULL DEFAULT '',
	input_tokens INTEGER NOT NULL DEFAULT 0,
	output_tokens INTEGER NOT NULL DEFAULT 0,
	edits_count INTEGER NOT NULL DEFAULT 0,
	created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_page_chat_messages_page ON page_chat_messages (site_id, page_id, created_at);
CREATE INDEX IF NOT EXISTS idx_page_chat_messages_usage ON page_chat_messages (site_id, created_at);
