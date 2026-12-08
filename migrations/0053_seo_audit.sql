-- Audit SEO du site entier : ce que le diagnostic de chaque page relève pour le référencement
-- (faits comparés entre les pages, défauts de la page, liens internes vérifiés), et les contrôles
-- qui valent pour tout le site (plan du site, robots.txt, favicon, page 404, image de partage).
--
-- `speed_scans.seo` vaut NULL pour une page analysée avant cet audit : elle sera relue à la
-- prochaine analyse. Additive : aucune donnée existante n'est modifiée.

ALTER TABLE speed_scans ADD COLUMN seo TEXT;

CREATE TABLE IF NOT EXISTS seo_site_checks (
	site_id TEXT PRIMARY KEY,
	checks TEXT NOT NULL,
	checked_at TEXT NOT NULL
);
