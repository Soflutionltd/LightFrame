-- ============================================
-- LIGHTFRAME — Composants synchronisés réutilisables (Synced Parts)
--
-- Migration strictement additive (compatible rollback, Cloudflare D1 et SQLite Node/VPS) :
--  - reusable_components : arbres de blocs nommés par site, référençables par `SyncedPart`.
-- ============================================

CREATE TABLE IF NOT EXISTS reusable_components (
	id TEXT PRIMARY KEY,
	site_id TEXT NOT NULL,
	slug TEXT NOT NULL,
	name TEXT NOT NULL,
	content TEXT NOT NULL DEFAULT '{"blocks":[]}',
	created_at TEXT NOT NULL,
	updated_at TEXT NOT NULL,
	UNIQUE (site_id, slug)
);

CREATE INDEX IF NOT EXISTS idx_reusable_components_site ON reusable_components(site_id);
