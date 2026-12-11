-- ============================================
-- LIGHTFRAME — Étape A : Abonnements boutique + Bus d'événements du site
--
-- 1. Colonnes d'abonnement rétrocompatibles sur `products` :
--    `billing_interval` NULL = paiement ponctuel ; 'month' | 'year' = abonnement récurrent.
--    `trial_days` = période d'essai gratuite (0 par défaut).
--    `provider_price_refs` = correspondance JSON optionnelle { stripe?: "price_...", paypal?: "P-..." }.
-- 2. Table `shop_subscriptions` = état de chaque abonnement client, synchronisé avec le prestataire.
-- 3. Tables `site_event_subscriptions` & `site_event_log` = bus d'événements inter-extensions
--    (webhooks signés HMAC-SHA256, réessais, journal d'audit borné).
-- ============================================

ALTER TABLE products ADD COLUMN billing_interval TEXT CHECK (billing_interval IS NULL OR billing_interval IN ('month', 'year'));
ALTER TABLE products ADD COLUMN trial_days INTEGER NOT NULL DEFAULT 0 CHECK (trial_days >= 0 AND trial_days <= 365);
ALTER TABLE products ADD COLUMN provider_price_refs TEXT NOT NULL DEFAULT '{}';

CREATE TABLE IF NOT EXISTS shop_subscriptions (
  id                       TEXT PRIMARY KEY,
  site_id                  TEXT NOT NULL,
  product_id               TEXT NOT NULL,
  email                    TEXT NOT NULL,
  customer_name            TEXT NOT NULL DEFAULT '',
  provider                 TEXT NOT NULL,
  provider_customer_id     TEXT NOT NULL DEFAULT '',
  provider_subscription_id TEXT NOT NULL DEFAULT '',
  status                   TEXT NOT NULL CHECK (status IN ('incomplete', 'trialing', 'active', 'past_due', 'canceled', 'expired')),
  billing_interval         TEXT NOT NULL CHECK (billing_interval IN ('month', 'year')),
  price_cents              INTEGER NOT NULL CHECK (price_cents >= 0),
  currency                 TEXT NOT NULL,
  current_period_start     TEXT,
  current_period_end       TEXT,
  cancel_at_period_end     INTEGER NOT NULL DEFAULT 0,
  canceled_at              TEXT,
  access_key               TEXT NOT NULL,
  metadata                 TEXT NOT NULL DEFAULT '{}',
  created_at               TEXT NOT NULL,
  updated_at               TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_shop_subs_site ON shop_subscriptions (site_id, status, created_at);
CREATE INDEX IF NOT EXISTS idx_shop_subs_email ON shop_subscriptions (site_id, email, status);
CREATE INDEX IF NOT EXISTS idx_shop_subs_provider ON shop_subscriptions (provider, provider_subscription_id);

CREATE TABLE IF NOT EXISTS site_event_subscriptions (
  id                TEXT PRIMARY KEY,
  site_id           TEXT NOT NULL,
  name              TEXT NOT NULL,
  extension_id      TEXT,
  endpoint_url      TEXT NOT NULL,
  events_json       TEXT NOT NULL,
  secret_enc        TEXT NOT NULL,
  enabled           INTEGER NOT NULL DEFAULT 1,
  last_status       TEXT,
  last_error        TEXT,
  last_delivered_at TEXT,
  failure_count     INTEGER NOT NULL DEFAULT 0,
  created_at        TEXT NOT NULL,
  updated_at        TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_site_event_subs_site ON site_event_subscriptions (site_id, enabled);

CREATE TABLE IF NOT EXISTS site_event_log (
  id              TEXT PRIMARY KEY,
  site_id         TEXT NOT NULL,
  event_type      TEXT NOT NULL,
  source          TEXT NOT NULL,
  payload_json    TEXT NOT NULL,
  delivered_count INTEGER NOT NULL DEFAULT 0,
  failed_count    INTEGER NOT NULL DEFAULT 0,
  created_at      TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_site_event_log_site ON site_event_log (site_id, created_at);
