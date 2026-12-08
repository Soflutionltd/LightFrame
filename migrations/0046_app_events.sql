-- ============================================
-- LIGHTFRAME — Statistiques d'application (extension `appstats`)
--
-- Usage de l'application mobile d'un site : ouvertures, écrans vus, événements nommés, envoyés par
-- l'application à POST /api/collect/app avec une clé d'envoi (droit `appstats:write`).
-- Mêmes règles que la mesure d'audience du site (migration 0011) : aucun identifiant d'appareil ni
-- de personne, adresse IP jamais enregistrée. `visitor` est une empreinte calculée avec le sel du
-- jour (`analytics_salts`), détruit le lendemain : aucun recoupement entre deux jours.
-- Conservation : 25 mois au plus, purge faite avec le compactage des statistiques du site.
-- Logique : src/lib/server/appstats/.
-- Migration additive.
-- ============================================

CREATE TABLE IF NOT EXISTS app_events (
  id           INTEGER PRIMARY KEY,
  site_id      TEXT NOT NULL,
  day          TEXT NOT NULL,
  created_at   INTEGER NOT NULL,
  visitor      TEXT NOT NULL,
  type         TEXT NOT NULL CHECK (type IN ('open', 'screen', 'event')),
  -- Nom de l'écran ou de l'événement ; absent pour une ouverture.
  name         TEXT,
  label        TEXT,
  platform     TEXT NOT NULL CHECK (platform IN ('ios', 'android')),
  app_version  TEXT,
  os_version   TEXT,
  language     TEXT,
  country      TEXT
);

-- Tableau de bord : tout part d'un site et d'une suite de jours.
CREATE INDEX IF NOT EXISTS idx_app_events_site_day ON app_events(site_id, day);
-- Limite de débit : événements récents d'une même empreinte.
CREATE INDEX IF NOT EXISTS idx_app_events_visitor ON app_events(site_id, visitor, created_at);
-- Purge des jours de plus de 25 mois, tous sites confondus.
CREATE INDEX IF NOT EXISTS idx_app_events_day ON app_events(day);
