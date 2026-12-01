-- ============================================
-- LIGHTFRAME - Artworks (Œuvres) schema
-- Run this in the Supabase SQL Editor AFTER schema.sql.
-- Enables real persistence for the gallery's core content type.
-- ============================================

-- ============================================
-- ARTWORKS (Œuvres)
-- ============================================
CREATE TABLE IF NOT EXISTS artworks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  site_id UUID REFERENCES sites(id) ON DELETE CASCADE NOT NULL,
  title TEXT NOT NULL,
  artist TEXT DEFAULT '',
  year TEXT DEFAULT '',
  medium TEXT DEFAULT '',
  dimensions TEXT DEFAULT '',
  price NUMERIC,
  currency TEXT DEFAULT 'EUR',
  description TEXT DEFAULT '',
  featured_image TEXT DEFAULT '',
  status TEXT DEFAULT 'draft' CHECK (status IN ('draft', 'published', 'sold')),
  sort_order INTEGER,
  published_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- ============================================
-- INDEXES
-- ============================================
CREATE INDEX IF NOT EXISTS idx_artworks_site ON artworks(site_id);
CREATE INDEX IF NOT EXISTS idx_artworks_status ON artworks(status);
CREATE INDEX IF NOT EXISTS idx_artworks_artist ON artworks(site_id, artist);
CREATE INDEX IF NOT EXISTS idx_artworks_updated ON artworks(updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_artworks_order ON artworks(site_id, sort_order);

-- ============================================
-- ROW LEVEL SECURITY
-- ============================================
ALTER TABLE artworks ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can view own artworks"
  ON artworks FOR SELECT
  USING (
    site_id IN (SELECT id FROM sites WHERE user_id = auth.uid())
  );

CREATE POLICY "Users can insert own artworks"
  ON artworks FOR INSERT
  WITH CHECK (
    site_id IN (SELECT id FROM sites WHERE user_id = auth.uid())
  );

CREATE POLICY "Users can update own artworks"
  ON artworks FOR UPDATE
  USING (
    site_id IN (SELECT id FROM sites WHERE user_id = auth.uid())
  );

CREATE POLICY "Users can delete own artworks"
  ON artworks FOR DELETE
  USING (
    site_id IN (SELECT id FROM sites WHERE user_id = auth.uid())
  );

-- Public can read published / sold artworks of published sites (for the live gallery)
CREATE POLICY "Public can view published artworks"
  ON artworks FOR SELECT
  USING (
    status IN ('published', 'sold') AND
    site_id IN (SELECT id FROM sites WHERE is_published = TRUE)
  );

-- ============================================
-- TRIGGERS
-- ============================================
CREATE OR REPLACE TRIGGER update_artworks_updated_at
  BEFORE UPDATE ON artworks
  FOR EACH ROW EXECUTE FUNCTION update_updated_at();
