-- ============================================
-- LIGHTFRAME — Préférences d'un compte dans l'administration
--
-- Réglages propres à une personne, valables sur tous ses sites : rubriques de la colonne de
-- gauche (ordre, rubriques masquées), optimisation des images à l'envoi.
-- ============================================

CREATE TABLE IF NOT EXISTS user_preferences (
  user_id    TEXT NOT NULL,
  key        TEXT NOT NULL,
  value      TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (user_id, key)
);
