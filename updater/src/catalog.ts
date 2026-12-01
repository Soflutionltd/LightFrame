/**
 * LIGHTFRAME — Bibliothèque des extensions proposées aux sites (GET /catalog).
 *
 * Pour l'instant, seulement les extensions intégrées au cœur : un site les installe en les
 * activant. Les extensions de développeurs indépendants (dépôt GitHub, copie signée, revue)
 * rejoindront cette liste avec le moteur d'extensions isolées.
 */

export const CATALOG_LOCALES = ['en', 'fr', 'de', 'it', 'es', 'pt'] as const;

type Localized = Record<(typeof CATALOG_LOCALES)[number], string>;

export interface CatalogEntry {
  id: string;
  author: string;
  /** Onglet « Mises en avant ». */
  featured: boolean;
  /** Onglet « Recommandées ». */
  recommended: boolean;
  name: Localized;
  description: Localized;
}

export const CATALOG: readonly CatalogEntry[] = [
  {
    id: 'gallery',
    author: 'Lightframe',
    featured: true,
    recommended: false,
    name: {
      en: 'Art gallery',
      fr: 'Galerie d’art',
      de: 'Kunstgalerie',
      it: 'Galleria d’arte',
      es: 'Galería de arte',
      pt: 'Galeria de arte'
    },
    description: {
      en: 'Artwork and artist catalogue: public artwork pages, grids, artist index, exhibition timeline and structured data for Google.',
      fr: 'Catalogue d’œuvres et d’artistes : fiches œuvre publiques, grilles, index des artistes, frise des expositions et données structurées pour Google.',
      de: 'Katalog von Kunstwerken und Künstlern: öffentliche Werkseiten, Raster, Künstlerverzeichnis, Ausstellungschronik und strukturierte Daten für Google.',
      it: 'Catalogo di opere e artisti: schede pubbliche delle opere, griglie, indice degli artisti, cronologia delle mostre e dati strutturati per Google.',
      es: 'Catálogo de obras y artistas: fichas públicas de obras, cuadrículas, índice de artistas, cronología de exposiciones y datos estructurados para Google.',
      pt: 'Catálogo de obras e artistas: fichas públicas das obras, grelhas, índice de artistas, cronologia das exposições e dados estruturados para o Google.'
    }
  }
];
