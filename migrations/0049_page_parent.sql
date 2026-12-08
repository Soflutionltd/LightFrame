-- ============================================
-- LIGHTFRAME — Pages rangées sous d'autres pages
--
-- Une page peut avoir une page parente (parent_id) : « Hébergement » regroupe ses chambres.
-- L'adresse d'une sous-page commence par celle de son parent (hebergement/chambre-double) ;
-- l'application la tient à jour. Migration additive.
-- ============================================
ALTER TABLE pages ADD COLUMN parent_id TEXT;

CREATE INDEX IF NOT EXISTS idx_pages_parent ON pages (site_id, parent_id);

-- Pages existantes : le parent se déduit de l'adresse (occasions/noel est rangée sous occasions)
-- quand une page du même site porte le début de l'adresse. `rtrim(slug, replace(slug, '/', ''))`
-- retire le dernier segment (il garde la barre), le second rtrim retire la barre.
UPDATE pages
SET parent_id = (
  SELECT parent.id FROM pages AS parent
  WHERE parent.site_id = pages.site_id
    AND parent.is_homepage = 0
    AND parent.slug = rtrim(rtrim(pages.slug, replace(pages.slug, '/', '')), '/')
)
WHERE is_homepage = 0 AND instr(slug, '/') > 0;
