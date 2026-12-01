-- ============================================
-- LIGHTFRAME — Sauvegardes complètes et incrémentales
--
-- backup_settings.incremental_frequency = sauvegardes incrémentales : off, hourly, daily ou weekly
--                                         (seuls les fichiers nouveaux ou modifiés depuis la dernière complète sont copiés).
-- backup_settings.full_frequency        = sauvegardes complètes : off, weekly ou monthly (tous les fichiers sont recopiés).
-- backup_settings.keep_count            = nombre de sauvegardes complètes gardées, avec leurs incrémentales.
-- backup_runs.mode                      = full ou incremental ; base_snapshot_id = complète sur laquelle s'appuie une incrémentale.
--
-- Migration additive : rien n'est supprimé ni renommé. L'ancienne colonne `frequency` reste et continue
-- d'être écrite (hourly y devient daily), pour qu'un retour à la version précédente garde une programmation.
-- Les sites déjà programmés reçoivent une complète par semaine.
-- ============================================

ALTER TABLE backup_settings ADD COLUMN incremental_frequency TEXT NOT NULL DEFAULT 'off'
  CHECK (incremental_frequency IN ('off', 'hourly', 'daily', 'weekly'));
ALTER TABLE backup_settings ADD COLUMN full_frequency TEXT NOT NULL DEFAULT 'off'
  CHECK (full_frequency IN ('off', 'weekly', 'monthly'));

UPDATE backup_settings
SET incremental_frequency = frequency,
    full_frequency = CASE WHEN frequency = 'off' THEN 'off' ELSE 'weekly' END;

ALTER TABLE backup_runs ADD COLUMN mode TEXT NOT NULL DEFAULT 'full' CHECK (mode IN ('full', 'incremental'));
ALTER TABLE backup_runs ADD COLUMN base_snapshot_id TEXT;
