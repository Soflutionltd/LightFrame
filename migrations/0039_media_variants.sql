-- Médias : tailles réduites d'une image, pour servir à chaque écran un fichier à sa mesure.
--
-- `variants` est un tableau JSON `[{"width":480,"url":"/r2/…w480.avif"}]`, vide ou NULL quand
-- l'image n'a pas (encore) de tailles réduites. `dimensions` (déjà présente) garde la largeur et
-- la hauteur de l'original : `{"width":1800,"height":1200}`.

ALTER TABLE media ADD COLUMN variants TEXT;
