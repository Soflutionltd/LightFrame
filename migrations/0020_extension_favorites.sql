-- ============================================
-- LIGHTFRAME — Extensions favorites de chaque compte (onglet « Favorites » de la bibliothèque)
--
-- `extension_id` est l'identifiant dans la bibliothèque : il peut désigner une extension
-- que cette version de Lightframe ne connaît pas encore.
-- ============================================

CREATE TABLE IF NOT EXISTS extension_favorites (
  user_id TEXT NOT NULL,
  extension_id TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (user_id, extension_id)
);
