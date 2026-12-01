-- ============================================
-- LIGHTFRAME — Journal des modifications d'une page
--
-- page_changes : une ligne par écriture du brouillon qui change son contenu.
--   changes    = blocs ajoutés, retirés, modifiés ou déplacés par cette écriture (tableau JSON),
--                avec l'avant / après abrégé de chaque champ : sert à lire, pas à restaurer.
--   editor_ids = comptes à l'origine de l'écriture (tableau JSON).
--   revision   = révision du brouillon après l'écriture.
--   before_version_id = version (page_versions) qui garde le brouillon tel qu'il était juste avant
--                cette écriture, quand il y en a une : c'est le point de retour proposé par le journal.
-- Le détail est gardé 90 jours. La restauration passe par page_versions, où le brouillon est
-- aussi gardé automatiquement (kind = 'auto') au plus une fois par minute d'activité.
-- Migration additive.
-- ============================================
CREATE TABLE IF NOT EXISTS page_changes (
  id TEXT PRIMARY KEY,
  page_id TEXT NOT NULL,
  site_id TEXT NOT NULL,
  created_at TEXT NOT NULL,
  revision INTEGER NOT NULL,
  editor_ids TEXT NOT NULL DEFAULT '[]',
  changes TEXT NOT NULL,
  before_version_id TEXT
);

CREATE INDEX IF NOT EXISTS idx_page_changes_page ON page_changes (page_id, created_at);
CREATE INDEX IF NOT EXISTS idx_page_changes_site ON page_changes (site_id);
