-- ============================================
-- LIGHTFRAME — Révision du brouillon et auteurs des versions
--
-- pages.revision            = compteur du brouillon : une écriture qui part d'une révision
--                             périmée est refusée (deux personnes ne s'écrasent plus).
-- pages.draft_editors       = comptes qui ont modifié le brouillon depuis la dernière version gardée.
-- pages.unpublished_editors = comptes qui l'ont modifié depuis la dernière publication.
-- pages.published_editors   = comptes à l'origine du contenu en ligne.
-- page_versions.kind        = origine de la version (publish, save, restore, initial, recovery).
-- page_versions.edited_by   = comptes à l'origine du contenu de la version (tableau JSON).
-- ============================================

ALTER TABLE pages ADD COLUMN revision INTEGER NOT NULL DEFAULT 0;
ALTER TABLE pages ADD COLUMN draft_editors TEXT NOT NULL DEFAULT '[]';
ALTER TABLE pages ADD COLUMN unpublished_editors TEXT NOT NULL DEFAULT '[]';
ALTER TABLE pages ADD COLUMN published_editors TEXT NOT NULL DEFAULT '[]';

ALTER TABLE page_versions ADD COLUMN kind TEXT NOT NULL DEFAULT 'publish';
ALTER TABLE page_versions ADD COLUMN edited_by TEXT NOT NULL DEFAULT '[]';

-- Versions existantes : l'origine se lit dans leur nom, l'auteur connu est celui de la publication.
UPDATE page_versions SET kind = 'restore' WHERE version_name LIKE 'pre-restore-%' OR version_name LIKE 'pre-revert-%';
UPDATE page_versions SET edited_by = json_array(created_by) WHERE created_by IS NOT NULL;
