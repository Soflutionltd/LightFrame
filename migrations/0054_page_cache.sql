-- ============================================
-- LIGHTFRAME — Pages publiques prêtes à servir
--
-- La page rendue pour un visiteur est rangée ici : la visite suivante la relit d'une seule requête,
-- sans refaire le rendu. Aucun réglage n'est demandé au site (ni zone Cloudflare, ni jeton).
--
-- `page_cache_state.generation` est le numéro de version du contenu : il avance à chaque écriture
-- que peut voir un visiteur. Une page rangée sous un autre numéro n'est plus jamais servie.
-- `expires_at` (millisecondes) borne la durée de vie d'une page, pour les contenus qui changent
-- sans écriture (publication programmée).
-- Migration additive.
-- ============================================
CREATE TABLE IF NOT EXISTS page_cache_state (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  generation INTEGER NOT NULL DEFAULT 0
);

INSERT OR IGNORE INTO page_cache_state (id, generation) VALUES (1, 0);

CREATE TABLE IF NOT EXISTS page_cache (
  cache_key TEXT PRIMARY KEY,
  generation INTEGER NOT NULL,
  headers TEXT NOT NULL,
  body TEXT NOT NULL,
  expires_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_page_cache_expires ON page_cache (expires_at);
