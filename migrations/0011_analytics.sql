-- Statistiques de fréquentation sans cookie ni stockage sur l'appareil du visiteur.
-- Événements détaillés gardés 13 mois, totaux journaliers 25 mois (durée maximale de la
-- dispense de consentement de la CNIL pour la mesure d'audience).
-- L'adresse IP n'est jamais enregistrée : `visitor` est une empreinte calculée avec un
-- sel du jour, détruit le lendemain, ce qui rend impossible tout recoupement entre deux jours.
-- Les attributs de la visite (provenance, page d'entrée) sont recopiés sur chaque événement :
-- n'importe quel rapport se filtre alors par une simple condition.

CREATE TABLE IF NOT EXISTS analytics_events (
  id               INTEGER PRIMARY KEY,
  site_id          TEXT NOT NULL,
  day              TEXT NOT NULL,
  created_at       INTEGER NOT NULL,
  visitor          TEXT NOT NULL,
  session          TEXT NOT NULL,
  type             TEXT NOT NULL CHECK (type IN ('pageview', 'click', 'form', 'conversion')),
  pageview_id      TEXT,
  path             TEXT NOT NULL,
  page_id          TEXT,
  entry            INTEGER NOT NULL DEFAULT 0,
  -- Visite
  landing_path     TEXT,
  referrer         TEXT,
  source           TEXT,
  channel          TEXT,
  utm_medium       TEXT,
  utm_campaign     TEXT,
  utm_term         TEXT,
  utm_content      TEXT,
  click_network    TEXT,
  -- Lieu et moment (heure locale du visiteur)
  country          TEXT,
  region           TEXT,
  city             TEXT,
  local_hour       INTEGER,
  weekday          INTEGER,
  -- Appareil
  device           TEXT,
  brand            TEXT,
  model            TEXT,
  browser          TEXT,
  browser_version  TEXT,
  os               TEXT,
  os_version       TEXT,
  screen           TEXT,
  language         TEXT,
  -- Engagement et performance de la page vue
  engaged_ms       INTEGER,
  scroll_pct       INTEGER,
  lcp              INTEGER,
  inp              INTEGER,
  cls              REAL,
  fcp              INTEGER,
  ttfb             INTEGER,
  -- Clics, formulaires et conversions
  block_id         TEXT,
  block_component  TEXT,
  target_label     TEXT,
  target_href      TEXT,
  link_kind        TEXT,
  goal             TEXT
);

CREATE INDEX IF NOT EXISTS idx_analytics_events_site_day ON analytics_events(site_id, day);
CREATE INDEX IF NOT EXISTS idx_analytics_events_site_time ON analytics_events(site_id, created_at);
CREATE INDEX IF NOT EXISTS idx_analytics_events_visitor ON analytics_events(visitor, created_at);
CREATE INDEX IF NOT EXISTS idx_analytics_events_pageview ON analytics_events(pageview_id);

-- Totaux d'une journée, gardés après la suppression du détail (13 à 25 mois).
CREATE TABLE IF NOT EXISTS analytics_daily (
  site_id      TEXT NOT NULL,
  day          TEXT NOT NULL,
  visitors     INTEGER NOT NULL DEFAULT 0,
  sessions     INTEGER NOT NULL DEFAULT 0,
  pageviews    INTEGER NOT NULL DEFAULT 0,
  clicks       INTEGER NOT NULL DEFAULT 0,
  conversions  INTEGER NOT NULL DEFAULT 0,
  contacts     INTEGER NOT NULL DEFAULT 0,
  bounces      INTEGER NOT NULL DEFAULT 0,
  converting   INTEGER NOT NULL DEFAULT 0,
  engaged_ms   INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (site_id, day)
);

CREATE TABLE IF NOT EXISTS analytics_salts (
  day   TEXT PRIMARY KEY,
  salt  TEXT NOT NULL
);
