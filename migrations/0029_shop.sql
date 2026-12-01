-- ============================================
-- LIGHTFRAME — Boutique (extension « shop »)
--
-- products       = produits ; prix TTC en centimes, taux de TVA en points de base (2000 = 20 %).
--                  stock NULL = illimité. Produit numérique : fichier privé dans R2
--                  (`<site>/private-…`, jamais servi par /r2/), remis par lien après paiement.
-- orders         = commandes ; lignes figées au moment de l'achat (prix, TVA, titre). access_key :
--                  donne accès à la page de la commande sans compte. provider_ref : session Stripe
--                  ou commande PayPal.
-- order_downloads = liens de téléchargement des produits numériques payés (empreinte du jeton,
--                  expiration, nombre d'usages).
-- shop_settings  = réglages par site : devise, livraison, pays, clés Stripe et PayPal chiffrées.
-- ============================================

CREATE TABLE IF NOT EXISTS products (
  id           TEXT PRIMARY KEY,
  site_id      TEXT NOT NULL,
  title        TEXT NOT NULL,
  slug         TEXT NOT NULL,
  description  TEXT NOT NULL DEFAULT '',
  price_cents  INTEGER NOT NULL CHECK (price_cents >= 0),
  vat_bps      INTEGER NOT NULL DEFAULT 2000 CHECK (vat_bps >= 0 AND vat_bps <= 10000),
  kind         TEXT NOT NULL DEFAULT 'physical' CHECK (kind IN ('physical', 'digital')),
  stock        INTEGER CHECK (stock IS NULL OR stock >= 0),
  images       TEXT NOT NULL DEFAULT '[]',
  file_key     TEXT,
  file_name    TEXT,
  status       TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published')),
  sort_order   INTEGER NOT NULL DEFAULT 0,
  created_at   TEXT NOT NULL,
  updated_at   TEXT NOT NULL,
  UNIQUE (site_id, slug)
);

CREATE INDEX IF NOT EXISTS idx_products_site ON products (site_id, status, sort_order);

CREATE TABLE IF NOT EXISTS orders (
  id             TEXT PRIMARY KEY,
  site_id        TEXT NOT NULL,
  number         INTEGER NOT NULL,
  access_key     TEXT NOT NULL,
  email          TEXT NOT NULL,
  name           TEXT NOT NULL DEFAULT '',
  address        TEXT NOT NULL DEFAULT '{}',
  items          TEXT NOT NULL,
  subtotal_cents INTEGER NOT NULL,
  shipping_cents INTEGER NOT NULL DEFAULT 0,
  vat_cents      INTEGER NOT NULL DEFAULT 0,
  total_cents    INTEGER NOT NULL,
  currency       TEXT NOT NULL,
  provider       TEXT NOT NULL CHECK (provider IN ('stripe', 'paypal')),
  provider_ref   TEXT NOT NULL DEFAULT '',
  status         TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'paid', 'shipped', 'cancelled', 'refunded')),
  lang           TEXT NOT NULL DEFAULT '',
  created_at     TEXT NOT NULL,
  paid_at        TEXT,
  updated_at     TEXT NOT NULL,
  UNIQUE (site_id, number)
);

CREATE INDEX IF NOT EXISTS idx_orders_site ON orders (site_id, status, created_at);
CREATE INDEX IF NOT EXISTS idx_orders_provider ON orders (provider, provider_ref);

CREATE TABLE IF NOT EXISTS order_downloads (
  id         TEXT PRIMARY KEY,
  site_id    TEXT NOT NULL,
  order_id   TEXT NOT NULL,
  product_id TEXT NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  expires_at TEXT NOT NULL,
  uses       INTEGER NOT NULL DEFAULT 0,
  max_uses   INTEGER NOT NULL DEFAULT 5,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS shop_settings (
  site_id             TEXT PRIMARY KEY,
  currency            TEXT NOT NULL DEFAULT 'EUR',
  shipping_cents      INTEGER NOT NULL DEFAULT 0,
  free_shipping_cents INTEGER,
  countries           TEXT NOT NULL DEFAULT '["FR"]',
  notify_email        TEXT NOT NULL DEFAULT '',
  stripe_secret       TEXT,
  stripe_webhook      TEXT,
  paypal_client_id    TEXT NOT NULL DEFAULT '',
  paypal_secret       TEXT,
  paypal_mode         TEXT NOT NULL DEFAULT 'sandbox' CHECK (paypal_mode IN ('sandbox', 'live')),
  updated_at          TEXT NOT NULL
);
