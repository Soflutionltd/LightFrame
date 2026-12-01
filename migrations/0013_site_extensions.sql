-- Extensions intégrées activées par site (registre : src/lib/extensions).
--
-- Le menu, le tableau de bord et le constructeur sont communs à tous les sites ; ce qui relève
-- d'un métier (galerie d'art) n'apparaît que si l'extension est active sur le site.
-- La galerie reste active là où elle sert déjà : œuvres en base ou widget galerie dans une page.

ALTER TABLE sites ADD COLUMN extensions TEXT NOT NULL DEFAULT '[]';

UPDATE sites SET extensions = '["gallery"]'
WHERE id IN (SELECT site_id FROM artworks)
   OR id IN (
     SELECT site_id FROM pages
     WHERE content LIKE '%"ArtworkGrid"%'
        OR content LIKE '%"ArtistIndex"%'
        OR content LIKE '%"ExhibitionTimeline"%'
        OR content LIKE '%"CatalogueArtist"%'
        OR content LIKE '%"CatalogueArtwork"%'
   );
