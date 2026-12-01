-- ============================================
-- LIGHTFRAME — Compteur des captures d'écran demandées par les assistants IA
--
-- page_preview peut rendre une image du brouillon, prise par un navigateur côté Cloudflare.
-- Ce temps de navigateur est facturé : chaque site a un plafond de captures par heure.
-- Une ligne par site et par heure (hour = début de l'heure, ISO 8601 UTC) ; les lignes de plus
-- de deux jours sont effacées au passage.
-- Migration additive.
-- ============================================
CREATE TABLE IF NOT EXISTS assistant_captures (
  site_id TEXT NOT NULL,
  hour TEXT NOT NULL,
  taken INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (site_id, hour)
);
