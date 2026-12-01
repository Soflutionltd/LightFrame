-- ============================================
-- LIGHTFRAME — Réglages propres à l'instance (clé → valeur)
-- Premier usage : `auto_update` ('true' / 'false'), la case
-- « Mises à jour automatiques » de la page Mises à jour.
-- ============================================

CREATE TABLE IF NOT EXISTS instance_settings (
  key        TEXT PRIMARY KEY,
  value      TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
