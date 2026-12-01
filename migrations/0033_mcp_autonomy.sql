-- ============================================
-- LIGHTFRAME — Mises en ligne d'un assistant IA sans accord, sur décision de la personne
--
-- Par défaut, un assistant connecté demande un accord dans l'administration avant de mettre en
-- ligne (0032). Une ligne ici dit que ce compte le laisse faire sur ce site :
--   until NULL      = sans limite, jusqu'à ce que la personne le réactive ;
--   until renseigné = jusqu'à cette date, puis l'accord redevient nécessaire tout seul.
-- Pas de ligne = accord demandé. Seule la personne, connectée à l'administration, écrit ici.
-- Migration additive.
-- ============================================

CREATE TABLE IF NOT EXISTS mcp_autonomy (
  user_id TEXT NOT NULL,
  site_id TEXT NOT NULL,
  until TEXT,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (user_id, site_id)
);
