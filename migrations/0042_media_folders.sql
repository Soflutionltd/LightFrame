-- ============================================
-- LIGHTFRAME — Dossiers de la médiathèque
--
-- Un dossier range des fichiers de la médiathèque d'un site ; il peut contenir d'autres dossiers
-- (parent_id). Un fichier est dans un dossier (media.folder_id) ou à la racine (NULL). Ranger un
-- fichier ne change ni son adresse ni son emplacement de stockage : aucun lien n'est touché.
-- Migration additive.
-- ============================================
CREATE TABLE IF NOT EXISTS media_folders (
  id TEXT PRIMARY KEY,
  site_id TEXT NOT NULL,
  parent_id TEXT,
  name TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_media_folders_site ON media_folders (site_id);

ALTER TABLE media ADD COLUMN folder_id TEXT;
