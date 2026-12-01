-- ============================================
-- LIGHTFRAME — Réglages généraux d'un site (onglet Réglages)
-- JSON : slogan, langue, fuseau horaire, format de date, articles par page,
-- adresse qui reçoit les demandes. Vide = valeurs par défaut du code.
-- ============================================

ALTER TABLE sites ADD COLUMN settings TEXT NOT NULL DEFAULT '{}';
