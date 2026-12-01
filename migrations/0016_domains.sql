-- Domaine : connexion d'un nom de domaine au site et surveillance (expiration, serveurs de noms,
-- MX, disponibilité).
--
-- Un domaine par site. Les opérations Cloudflare passent par le service central
-- (lightframe-updater) ; cette table garde l'état affiché, les enregistrements retirés à la
-- bascule (rendus à la déconnexion) et le relevé de la surveillance.

CREATE TABLE IF NOT EXISTS site_domains (
  site_id           TEXT PRIMARY KEY,
  hostname          TEXT NOT NULL UNIQUE,
  method            TEXT NOT NULL CHECK (method IN ('nameservers', 'cname')),
  phase             TEXT NOT NULL CHECK (phase IN ('awaiting_nameservers', 'ready_to_switch', 'live', 'awaiting_cname')),
  state             TEXT NOT NULL DEFAULT '{}',
  replaced_records  TEXT NOT NULL DEFAULT '[]',
  watch             TEXT NOT NULL DEFAULT '{}',
  last_error        TEXT,
  live_at           TEXT,
  checked_at        TEXT,
  created_at        TEXT NOT NULL,
  updated_at        TEXT NOT NULL
);
