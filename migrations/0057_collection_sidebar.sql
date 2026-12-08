-- ============================================
-- LIGHTFRAME — Collections épinglables dans la barre latérale
--
-- Permet de promouvoir n'importe quelle collection en écran direct dans le menu de l'admin
-- et la palette ⌘K (niveau 1 : sur-mesure instantané sans redéploiement).
-- Migration additive.
-- ============================================
ALTER TABLE collections ADD COLUMN in_sidebar INTEGER NOT NULL DEFAULT 0;
