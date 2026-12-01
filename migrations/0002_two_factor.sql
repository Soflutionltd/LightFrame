-- ============================================
-- LIGHTFRAME — 2FA (Better Auth twoFactor plugin)
-- Ajoute le support TOTP + OTP email + codes de secours.
--
-- Appliquer : wrangler d1 migrations apply <db_auth_name>
-- Cible : la base D1 liée à AUTH_DB (tables Better Auth: user/session/account).
-- ============================================

-- Flag d'activation 2FA sur le compte (0/1, NULL = jamais configuré)
ALTER TABLE user ADD COLUMN twoFactorEnabled INTEGER;

-- Secret TOTP + codes de secours (1 ligne par user)
CREATE TABLE IF NOT EXISTS twoFactor (
  id          TEXT PRIMARY KEY,
  userId      TEXT NOT NULL,
  secret      TEXT,
  backupCodes TEXT,
  verified    INTEGER
);

CREATE INDEX IF NOT EXISTS idx_twofactor_user ON twoFactor(userId);
