-- ============================================
-- LIGHTFRAME — Moteur de traduction exécuté dans le navigateur (Lingojet)
--
-- Lingojet traduit dans le navigateur de l'administrateur, sur la page Traductions : le Worker ne
-- traduit rien lui-même. Le choix est rangé dans une colonne à part : `provider` vaut alors 'off'
-- et `browser_engine` 'lingojet'. Une colonne ajoutée plutôt qu'une contrainte CHECK élargie
-- (qui obligerait à recréer la table) : une version antérieure de LightFrame, remise en place
-- après une mise à jour ratée, lit simplement « traduction automatique coupée ».
-- ============================================

ALTER TABLE translation_settings ADD COLUMN browser_engine TEXT NOT NULL DEFAULT '' CHECK (browser_engine IN ('', 'lingojet'));
