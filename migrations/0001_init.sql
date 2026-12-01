-- ============================================
-- LIGHTFRAME — Schéma contenu (SQLite / Cloudflare D1)
-- Modèle self-host : D1 = store primaire (lecture + écriture).
-- Portable : aucune dépendance Supabase Cloud requise.
--
-- Appliquer : wrangler d1 migrations apply AUTH_DB --remote
-- (les tables Better Auth sont créées par 0000_auth.sql)
-- ============================================

-- Conventions SQLite :
--   - id          : TEXT (UUID généré côté app via crypto.randomUUID())
--   - timestamps  : TEXT ISO-8601 (UTC)
--   - JSON        : TEXT (sérialisé), parsé côté adapter
--   - booléens    : INTEGER 0/1

-- ============================================
-- PROFILES (miroir applicatif du user better-auth)
-- ============================================
CREATE TABLE IF NOT EXISTS profiles (
  id                    TEXT PRIMARY KEY,
  email                 TEXT NOT NULL,
  full_name             TEXT,
  avatar_url            TEXT,
  plan                  TEXT NOT NULL DEFAULT 'free' CHECK (plan IN ('free','pro','business')),
  stripe_customer_id    TEXT,
  stripe_subscription_id TEXT,
  created_at            TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at            TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

-- ============================================
-- SITES
-- ============================================
CREATE TABLE IF NOT EXISTS sites (
  id            TEXT PRIMARY KEY,
  user_id       TEXT NOT NULL,
  name          TEXT NOT NULL,
  slug          TEXT NOT NULL UNIQUE,
  custom_domain TEXT,
  favicon_url   TEXT,
  global_styles TEXT NOT NULL DEFAULT '{}',
  seo_defaults  TEXT NOT NULL DEFAULT '{}',
  is_published  INTEGER NOT NULL DEFAULT 0,
  published_at  TEXT,
  created_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

-- ============================================
-- PAGES (contenu = blocs JSON)
-- ============================================
CREATE TABLE IF NOT EXISTS pages (
  id          TEXT PRIMARY KEY,
  site_id     TEXT NOT NULL,
  title       TEXT NOT NULL,
  slug        TEXT NOT NULL,
  content     TEXT NOT NULL DEFAULT '{"blocks":[]}',
  seo         TEXT NOT NULL DEFAULT '{}',
  is_homepage INTEGER NOT NULL DEFAULT 0,
  status      TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','published')),
  created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE(site_id, slug)
);

-- ============================================
-- MEDIA (métadonnées ; binaires sur R2)
-- ============================================
CREATE TABLE IF NOT EXISTS media (
  id            TEXT PRIMARY KEY,
  site_id       TEXT NOT NULL,
  filename      TEXT NOT NULL,
  original_name TEXT NOT NULL,
  url           TEXT NOT NULL,
  type          TEXT NOT NULL,
  size          INTEGER NOT NULL,
  dimensions    TEXT,
  alt_text      TEXT,
  created_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

-- ============================================
-- TEMPLATES (globaux)
-- ============================================
CREATE TABLE IF NOT EXISTS templates (
  id            TEXT PRIMARY KEY,
  name          TEXT NOT NULL,
  slug          TEXT NOT NULL UNIQUE,
  description   TEXT,
  category      TEXT NOT NULL,
  thumbnail_url TEXT,
  content       TEXT NOT NULL DEFAULT '{"blocks":[]}',
  is_premium    INTEGER NOT NULL DEFAULT 0,
  created_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

-- ============================================
-- POSTS (blog)
-- ============================================
CREATE TABLE IF NOT EXISTS posts (
  id             TEXT PRIMARY KEY,
  site_id        TEXT NOT NULL,
  title          TEXT NOT NULL,
  slug           TEXT NOT NULL,
  content        TEXT NOT NULL DEFAULT '',
  excerpt        TEXT NOT NULL DEFAULT '',
  featured_image TEXT NOT NULL DEFAULT '',
  category       TEXT NOT NULL DEFAULT '',
  tags           TEXT NOT NULL DEFAULT '[]',
  author_id      TEXT,
  status         TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','published')),
  published_at   TEXT,
  created_at     TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at     TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE(site_id, slug)
);

-- ============================================
-- COLLECTIONS (types de contenu dynamiques, façon ACF/CPT)
-- ============================================
CREATE TABLE IF NOT EXISTS collections (
  id          TEXT PRIMARY KEY,
  site_id     TEXT NOT NULL,
  name        TEXT NOT NULL,
  slug        TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  fields      TEXT NOT NULL DEFAULT '[]',
  created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE(site_id, slug)
);

CREATE TABLE IF NOT EXISTS collection_items (
  id            TEXT PRIMARY KEY,
  collection_id TEXT NOT NULL,
  data          TEXT NOT NULL DEFAULT '{}',
  status        TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','published')),
  created_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

-- ============================================
-- MENUS (navigation)
-- ============================================
CREATE TABLE IF NOT EXISTS menus (
  id         TEXT PRIMARY KEY,
  site_id    TEXT NOT NULL,
  name       TEXT NOT NULL,
  slug       TEXT NOT NULL,
  items      TEXT NOT NULL DEFAULT '[]',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE(site_id, slug)
);

-- ============================================
-- PAGE VERSIONS (historique)
-- ============================================
CREATE TABLE IF NOT EXISTS page_versions (
  id           TEXT PRIMARY KEY,
  page_id      TEXT NOT NULL,
  content      TEXT NOT NULL,
  version_name TEXT,
  created_by   TEXT,
  created_at   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

-- ============================================
-- ARTWORKS (Œuvres — cœur métier galerie)
-- ============================================
CREATE TABLE IF NOT EXISTS artworks (
  id             TEXT PRIMARY KEY,
  site_id        TEXT NOT NULL,
  title          TEXT NOT NULL,
  artist         TEXT NOT NULL DEFAULT '',
  year           TEXT NOT NULL DEFAULT '',
  medium         TEXT NOT NULL DEFAULT '',
  dimensions     TEXT NOT NULL DEFAULT '',
  price          REAL,
  currency       TEXT NOT NULL DEFAULT 'EUR',
  description    TEXT NOT NULL DEFAULT '',
  featured_image TEXT NOT NULL DEFAULT '',
  status         TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','published','sold')),
  sort_order     INTEGER,
  published_at   TEXT,
  created_at     TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at     TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

-- ============================================
-- INDEXES
-- ============================================
CREATE INDEX IF NOT EXISTS idx_sites_user        ON sites(user_id);
CREATE INDEX IF NOT EXISTS idx_sites_published    ON sites(is_published);
CREATE INDEX IF NOT EXISTS idx_pages_site         ON pages(site_id);
CREATE INDEX IF NOT EXISTS idx_pages_status       ON pages(status);
CREATE INDEX IF NOT EXISTS idx_pages_homepage     ON pages(site_id, is_homepage);
CREATE INDEX IF NOT EXISTS idx_media_site         ON media(site_id);
CREATE INDEX IF NOT EXISTS idx_posts_site         ON posts(site_id);
CREATE INDEX IF NOT EXISTS idx_posts_status       ON posts(status);
CREATE INDEX IF NOT EXISTS idx_collections_site   ON collections(site_id);
CREATE INDEX IF NOT EXISTS idx_collitems_coll     ON collection_items(collection_id);
CREATE INDEX IF NOT EXISTS idx_menus_site         ON menus(site_id);
CREATE INDEX IF NOT EXISTS idx_page_versions_page ON page_versions(page_id);
CREATE INDEX IF NOT EXISTS idx_artworks_site      ON artworks(site_id);
CREATE INDEX IF NOT EXISTS idx_artworks_status    ON artworks(status);
CREATE INDEX IF NOT EXISTS idx_artworks_order     ON artworks(site_id, sort_order);
