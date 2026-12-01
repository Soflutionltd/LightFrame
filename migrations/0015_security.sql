-- Sécurité : journal, sondes des robots, contrôles automatiques, limiteur de connexion.
--
-- Les adresses IP sont des données personnelles : tout est effacé au bout de 6 mois
-- par le contrôle automatique (intérêt légitime de sécurité, durée limitée).

-- Journal : connexions, double authentification, comptes, clés d'API, fichiers refusés, accès refusés.
-- `site_id` vide pour un événement de compte (connexion), rattaché au site par ses membres.
CREATE TABLE IF NOT EXISTS security_events (
  id          TEXT PRIMARY KEY,
  site_id     TEXT,
  user_id     TEXT,
  email       TEXT,
  kind        TEXT NOT NULL,
  severity    TEXT NOT NULL CHECK (severity IN ('info', 'warning', 'critical')),
  ip          TEXT,
  country     TEXT,
  user_agent  TEXT,
  path        TEXT,
  detail      TEXT NOT NULL DEFAULT '{}',
  created_at  TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_security_events_time ON security_events(created_at);
CREATE INDEX IF NOT EXISTS idx_security_events_email ON security_events(email, kind, created_at);
CREATE INDEX IF NOT EXISTS idx_security_events_user ON security_events(user_id, kind, created_at);

-- Sondes des robots (/wp-login.php, /.env…) : un compteur par jour et par adresse visée.
CREATE TABLE IF NOT EXISTS security_probes (
  day           TEXT NOT NULL,
  path          TEXT NOT NULL,
  category      TEXT NOT NULL,
  hits          INTEGER NOT NULL DEFAULT 0,
  last_ip       TEXT,
  last_country  TEXT,
  last_seen     TEXT NOT NULL,
  PRIMARY KEY (day, path)
);

-- Contrôles automatiques (toutes les heures) : constats et état des membres et clés à cet instant.
CREATE TABLE IF NOT EXISTS security_scans (
  id          TEXT PRIMARY KEY,
  site_id     TEXT NOT NULL,
  source      TEXT NOT NULL CHECK (source IN ('schedule', 'manual')),
  findings    TEXT NOT NULL DEFAULT '[]',
  snapshot    TEXT NOT NULL DEFAULT '{}',
  created_at  TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_security_scans_site ON security_scans(site_id, created_at);
CREATE INDEX IF NOT EXISTS idx_security_scans_time ON security_scans(created_at);

-- Limiteur de Better Auth stocké en base : partagé par toutes les instances du Worker.
CREATE TABLE IF NOT EXISTS rateLimit (
  id           TEXT PRIMARY KEY,
  key          TEXT NOT NULL UNIQUE,
  count        INTEGER NOT NULL,
  lastRequest  INTEGER NOT NULL
);
