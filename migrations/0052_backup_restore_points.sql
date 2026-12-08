-- ============================================
-- LIGHTFRAME — Points de restauration automatiques
--
-- backup_settings.checkpoints_enabled = un point de restauration est pris avant chaque gros changement
--                                       (mise à jour, import, suppression, styles, assistant IA). Activé par défaut.
-- backup_runs.reason                  = motif d'un point de restauration (source 'pre-restore') : restore, update,
--                                       import, delete, ai ou styles. NULL pour les sauvegardes d'avant cette version.
--
-- Migration additive : rien n'est supprimé ni renommé.
-- ============================================

ALTER TABLE backup_settings ADD COLUMN checkpoints_enabled INTEGER NOT NULL DEFAULT 1;
ALTER TABLE backup_runs ADD COLUMN reason TEXT;
