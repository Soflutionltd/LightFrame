-- ============================================
-- LIGHTFRAME — Brouillon / publié pour les styles globaux et les menus
--
-- NULL = la version en ligne est le brouillon lui-même (état des bases
-- existantes : rien ne change à l'application de la migration).
-- La première modification fige l'ancienne valeur ici ; « Publier »
-- remet la colonne à NULL.
-- ============================================

ALTER TABLE sites ADD COLUMN published_global_styles TEXT;
ALTER TABLE menus ADD COLUMN published_items TEXT;
