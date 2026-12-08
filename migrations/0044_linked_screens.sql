-- ============================================
-- LIGHTFRAME — Écrans reliés
--
-- Un site peut déclarer des écrans d'administration servis par un autre Worker sur le même nom
-- d'hôte (routes Cloudflare par chemin). Chacun apparaît dans le menu de l'admin, rubrique
-- « Extensions » : `[{ "label": "Catalogue", "path": "/admin/catalogue" }]`.
-- Validation : src/lib/extensions/linked-screens.ts.
-- Migration additive.
-- ============================================
ALTER TABLE sites ADD COLUMN linked_screens TEXT NOT NULL DEFAULT '[]';
