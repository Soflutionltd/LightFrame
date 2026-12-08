-- ============================================
-- LIGHTFRAME — Applications d'authentification TOTP nommées (multi-TOTP).
-- Permet d'enregistrer plusieurs logiciels/appareils TOTP nommés par compte
-- (ex. 1Password, Google Authenticator, Apple Mots de passe) et de les
-- supprimer individuellement tout en conservant `twoFactor` synchronisée.
-- ============================================

CREATE TABLE IF NOT EXISTS totp_authenticators (
  id           TEXT PRIMARY KEY,
  user_id      TEXT NOT NULL,
  name         TEXT NOT NULL,
  secret       TEXT NOT NULL,
  created_at   TEXT NOT NULL,
  last_used_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_totp_authenticators_user ON totp_authenticators(user_id);

-- Reprise automatique des comptes existants qui avaient déjà un jeton TOTP vérifié.
INSERT OR IGNORE INTO totp_authenticators (id, user_id, name, secret, created_at)
SELECT
  'legacy-' || id,
  userId,
  '',
  secret,
  COALESCE(
    (SELECT updatedAt FROM user WHERE user.id = twoFactor.userId),
    strftime('%Y-%m-%dT%H:%M:%SZ', 'now')
  )
FROM twoFactor
WHERE secret IS NOT NULL AND trim(secret) != '' AND (verified IS NULL OR verified != 0);
