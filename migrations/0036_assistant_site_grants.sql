-- ============================================
-- LIGHTFRAME — Sites ouverts à chaque assistant IA connecté
--
-- Un assistant connecté à un compte (accord OAuth, table oauthConsent) ne voit aucun site tant
-- qu'une personne ne lui en a pas ouvert un, site par site : à l'accord, en cochant les sites, ou
-- depuis « Connecter une IA ». Une ligne = ce compte laisse cet assistant agir sur ce site.
-- Seule une personne connectée à l'administration en ajoute ; l'assistant peut seulement retirer
-- la sienne. Un administrateur du site retire celle de n'importe quel compte.
-- Pas de reprise des connexions existantes : chacune se rouvre à la main, site par site.
-- Migration additive.
-- ============================================

CREATE TABLE IF NOT EXISTS assistant_site_grants (
  site_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  client_id TEXT NOT NULL,
  granted_at TEXT NOT NULL,
  granted_by TEXT NOT NULL,
  PRIMARY KEY (site_id, user_id, client_id)
);

CREATE INDEX IF NOT EXISTS idx_assistant_site_grants_client ON assistant_site_grants (user_id, client_id);
