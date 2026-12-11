-- ============================================
-- LIGHTFRAME — Identité utilisateur : identifiant de connexion, prénom et nom
--
-- Compatible avec le plugin `username` de Better Auth (`username` normalisé en
-- minuscules + `displayUsername` tel que saisi) et rétrocompatible avec tous les
-- comptes déjà créés (colonnes optionnelles en base, obligatoires à l'inscription).
-- ============================================

ALTER TABLE user ADD COLUMN username TEXT;
ALTER TABLE user ADD COLUMN displayUsername TEXT;
ALTER TABLE user ADD COLUMN first_name TEXT;
ALTER TABLE user ADD COLUMN last_name TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS idx_user_username ON user(username);
