-- ============================================
-- LIGHTFRAME — Langue de l'administration choisie par chaque compte
--
-- NULL : pas de choix, la langue du navigateur s'applique (puis l'anglais).
-- ============================================

ALTER TABLE user ADD COLUMN locale TEXT;
