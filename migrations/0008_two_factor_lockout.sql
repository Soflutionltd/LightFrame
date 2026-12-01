-- ============================================
-- LIGHTFRAME — Verrouillage 2FA (Better Auth ≥ 1.7)
-- Better Auth 1.7 compte les codes 2FA erronés et verrouille le compte un
-- temps. Sans ces colonnes, il refuse de démarrer (« Database schema
-- mismatch ») et toute connexion répond 500.
-- ============================================

ALTER TABLE twoFactor ADD COLUMN failedVerificationCount INTEGER DEFAULT 0;
ALTER TABLE twoFactor ADD COLUMN lockedUntil TEXT;
