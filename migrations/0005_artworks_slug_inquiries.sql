-- ============================================
-- LIGHTFRAME — Lot 1 : fiches d'œuvre adressables + demandes d'intérêt
--
-- 1. artworks.slug     : URL stable d'une fiche œuvre (/oeuvres/<slug>)
-- 2. artworks.artist_id: rattachement à un item de la collection « artists »
--                        (texte libre `artist` conservé pour compatibilité)
-- 3. inquiries         : demandes d'intérêt envoyées depuis le site public
--
-- ATTENTION : `ALTER TABLE ... ADD COLUMN` n'est pas idempotent en SQLite.
-- Ce fichier ne doit être appliqué qu'une seule fois par base.
-- ============================================

ALTER TABLE artworks ADD COLUMN slug TEXT NOT NULL DEFAULT '';
ALTER TABLE artworks ADD COLUMN artist_id TEXT;

-- Index partiel : les slugs vides (non encore générés) n'entrent pas en collision.
CREATE UNIQUE INDEX IF NOT EXISTS idx_artworks_site_slug
  ON artworks(site_id, slug) WHERE slug <> '';

CREATE INDEX IF NOT EXISTS idx_artworks_artist_id ON artworks(artist_id);

-- ============================================
-- INQUIRIES (demandes d'intérêt / leads)
-- ============================================
CREATE TABLE IF NOT EXISTS inquiries (
  id            TEXT PRIMARY KEY,
  site_id       TEXT NOT NULL,
  -- Sujet de la demande : œuvre précise, artiste, exposition, ou contact général
  subject_type  TEXT NOT NULL DEFAULT 'contact'
                CHECK (subject_type IN ('artwork','artist','exhibition','contact')),
  subject_id    TEXT,
  -- Libellé figé au moment de l'envoi (le sujet peut être renommé/supprimé ensuite)
  subject_label TEXT NOT NULL DEFAULT '',
  name          TEXT NOT NULL,
  email         TEXT NOT NULL,
  phone         TEXT NOT NULL DEFAULT '',
  message       TEXT NOT NULL DEFAULT '',
  -- Page d'origine (traçabilité)
  source_path   TEXT NOT NULL DEFAULT '',
  status        TEXT NOT NULL DEFAULT 'new'
                CHECK (status IN ('new','read','answered','archived')),
  created_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE INDEX IF NOT EXISTS idx_inquiries_site ON inquiries(site_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_inquiries_status ON inquiries(site_id, status);
CREATE INDEX IF NOT EXISTS idx_inquiries_subject ON inquiries(subject_type, subject_id);
