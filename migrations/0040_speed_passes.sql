-- Vitesse, socle : plusieurs passages par analyse, rapport brut dans R2, instantanés épinglés,
-- et file d'attente des passages à faire par la tâche planifiée.
--
-- Google ressert la même mesure pendant environ une minute : les passages d'une analyse sont
-- donc espacés. Le premier est fait au clic, les suivants par la tâche planifiée.
--
-- `passes` : un objet JSON par passage (heure de la mesure chez Google, clé du rapport, résultat).
-- Les colonnes de notes de la ligne portent le passage médian. `path` vaut un chemin du site
-- (« /contact ») ou une adresse complète pour une mesure externe (« https://… »).

ALTER TABLE speed_audits ADD COLUMN runs_target INTEGER NOT NULL DEFAULT 1;
ALTER TABLE speed_audits ADD COLUMN passes TEXT NOT NULL DEFAULT '[]';
ALTER TABLE speed_audits ADD COLUMN report_key TEXT;
ALTER TABLE speed_audits ADD COLUMN pinned_label TEXT;

-- `audit_id` vide : nouvelle analyse d'un seul passage (après une publication).
-- `audit_id` renseigné : passage à ajouter à cette analyse.
CREATE TABLE IF NOT EXISTS speed_queue (
  id          TEXT PRIMARY KEY,
  site_id     TEXT NOT NULL,
  path        TEXT NOT NULL,
  strategy    TEXT NOT NULL CHECK (strategy IN ('mobile', 'desktop')),
  audit_id    TEXT NOT NULL DEFAULT '',
  url         TEXT NOT NULL,
  locale      TEXT NOT NULL,
  attempts    INTEGER NOT NULL DEFAULT 0,
  created_at  TEXT NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_speed_queue_job ON speed_queue(site_id, path, strategy, audit_id);

-- Mesures d'adresses externes réservées sur la dernière heure : limite de débit par site,
-- comptée avant l'appel à Google (une mesure qui échoue compte aussi).
CREATE TABLE IF NOT EXISTS speed_external_log (
  id          TEXT PRIMARY KEY,
  site_id     TEXT NOT NULL,
  created_at  TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_speed_external_log_site ON speed_external_log(site_id, created_at);
