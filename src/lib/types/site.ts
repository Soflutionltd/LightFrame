/**
 * LIGHTFRAME - Site Type Definitions
 */

import type { ExtensionId } from '#lib/extensions/index.js';

/** Global styles configuration */
export interface GlobalStyles {
  colors?: {
    primary?: string;
    secondary?: string;
    accent?: string;
    background?: string;
    text?: string;
    muted?: string;
    border?: string;
  };
  fonts?: {
    heading?: string;
    body?: string;
  };
  spacing?: {
    base?: string;
    section?: string;
  };
  borderRadius?: string;
  /** Animations d'apparition au défilement sur le site publié (désactivées par défaut). */
  motion?: 'none' | 'reveal';
}

/** SEO defaults */
export interface SEODefaults {
  title?: string;
  description?: string;
  image?: string;
  /** robots.txt : demande aux robots d'entraînement des IA de ne pas lire le site. */
  disallowAiTraining?: boolean;
  /** Toutes les pages en `noindex`, plan du site vide, IndexNow muet (site en préparation). */
  noindex?: boolean;
}

/** Réglages généraux (colonne `sites.settings`) ; absents = valeurs par défaut du code. */
export interface SiteSettings {
  tagline?: string;
  language?: import('#lib/utils/site-settings.js').SiteLanguage;
  /** Langues secondaires du site, traduites et servies sous `/<langue>/`. */
  languages?: import('#lib/utils/site-settings.js').SiteLanguage[];
  timezone?: string;
  dateStyle?: import('#lib/utils/site-settings.js').DateStyle;
  postsPerPage?: number;
  /** Destinataire des demandes du site ; vide = secret d'instance `INQUIRY_TO`. */
  inquiryEmail?: string;
  /** Commentaires des articles ouverts aux visiteurs (validés avant affichage). */
  comments?: boolean;
}

/** Site data */
export interface Site {
  id: string;
  user_id: string;
  name: string;
  slug: string;
  custom_domain?: string;
  favicon_url?: string;
  global_styles: GlobalStyles;
  /** Styles en ligne quand ils diffèrent du brouillon `global_styles` ; null = identiques. */
  published_global_styles?: GlobalStyles | null;
  seo_defaults: SEODefaults;
  settings: SiteSettings;
  /** Extensions intégrées actives (galerie d'art…). */
  extensions: ExtensionId[];
  is_published: boolean;
  published_at?: string;
  created_at: string;
  updated_at: string;
}

/** Create site payload */
export interface CreateSitePayload {
  name: string;
  slug: string;
  custom_domain?: string;
  favicon_url?: string;
  global_styles?: GlobalStyles;
  seo_defaults?: SEODefaults;
}

/** Update site payload */
export interface UpdateSitePayload {
  name?: string;
  slug?: string;
  custom_domain?: string;
  favicon_url?: string;
  global_styles?: GlobalStyles;
  seo_defaults?: SEODefaults;
  settings?: SiteSettings;
  extensions?: ExtensionId[];
  is_published?: boolean;
}
