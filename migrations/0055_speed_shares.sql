-- Vitesse, partage : liens publics en lecture seule vers une comparaison de deux mesures.
--
-- Le lien porte un jeton tiré au hasard ; seule son empreinte SHA-256 est gardée ici, le jeton
-- lui-même n'est montré qu'une fois, à la création. La comparaison partagée est une copie figée,
-- déposée dans le bucket sous `speed-shares/` : la page publique ne lit jamais les mesures vivantes.
--
-- (Les numéros 0043 et 0044 sont pris par le moteur SEO.)

CREATE TABLE IF NOT EXISTS speed_shares (
  id           TEXT PRIMARY KEY,
  site_id      TEXT NOT NULL,
  token_hash   TEXT NOT NULL,
  a_label      TEXT NOT NULL,
  b_label      TEXT NOT NULL,
  payload_key  TEXT NOT NULL,
  created_by   TEXT,
  created_at   TEXT NOT NULL,
  expires_at   TEXT NOT NULL,
  revoked_at   TEXT
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_speed_shares_token ON speed_shares(token_hash);
CREATE INDEX IF NOT EXISTS idx_speed_shares_site ON speed_shares(site_id, created_at);
