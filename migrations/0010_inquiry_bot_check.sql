-- ============================================
-- LIGHTFRAME — Contrôle anti-robots des demandes (Turnstile)
-- ============================================
-- Résultat du contrôle au moment de l'envoi :
--   'skipped'    Turnstile n'est pas configuré sur l'instance
--   'passed'     jeton validé par Cloudflare
--   'unverified' Turnstile injoignable ou widget non chargé : la demande est
--                gardée (aucun contact perdu) et signalée dans l'admin
ALTER TABLE inquiries ADD COLUMN bot_check TEXT NOT NULL DEFAULT 'skipped'
  CHECK (bot_check IN ('skipped','passed','unverified'));
