-- ============================================
-- LIGHTFRAME — Draft vs published page content
-- content            = brouillon éditable
-- published_content  = snapshot servi au public
-- page_versions      = historique à chaque publish (rollback)
-- ============================================

ALTER TABLE pages ADD COLUMN published_content TEXT;

-- Pages déjà publiées : le contenu courant devient la version live
UPDATE pages
SET published_content = content
WHERE status = 'published' AND published_content IS NULL;
