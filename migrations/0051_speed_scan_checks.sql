-- Vitesse, notes maison : contrôles Accessibilité, Bonnes pratiques et SEO de chaque page, relevés
-- dans son HTML rendu et ses en-têtes. Un objet JSON par contrôle applicable (identifiant de l'audit
-- Lighthouse repris, réussite, ressources en défaut) ; les notes sont calculées à l'affichage.
--
-- NULL pour une page analysée avant ces contrôles : elle n'a pas encore de note.

ALTER TABLE speed_scans ADD COLUMN checks TEXT;
