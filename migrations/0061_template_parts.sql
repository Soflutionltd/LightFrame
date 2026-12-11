-- ============================================
-- LIGHTFRAME — Zones globales éditables (Template Parts : header, footer, overlay)
--
-- Migration strictement additive (compatible rollback, Cloudflare D1 et SQLite Node/VPS) :
--  - template_parts : arbres de blocs JSON (brouillon + publié) par zone et par site.
--  - Un site sans template_part pour une zone conserve son gabarit par défaut (SiteHeader / SiteFooter).
-- ============================================

CREATE TABLE IF NOT EXISTS template_parts (
	id TEXT PRIMARY KEY,
	site_id TEXT NOT NULL,
	area TEXT NOT NULL CHECK (area IN ('header', 'footer', 'overlay')),
	title TEXT NOT NULL DEFAULT '',
	content TEXT NOT NULL DEFAULT '{"blocks":[]}',
	published_content TEXT,
	status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published')),
	created_at TEXT NOT NULL,
	updated_at TEXT NOT NULL,
	UNIQUE (site_id, area)
);

CREATE INDEX IF NOT EXISTS idx_template_parts_site ON template_parts(site_id);
