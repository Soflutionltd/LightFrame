/**
 * LIGHTFRAME - Site Type Definitions
 */

import type { ExtensionId } from '#lib/extensions/index.js';
import type { LinkedScreen } from '#lib/extensions/linked-screens.js';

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
  /** Polices ajoutées depuis la bibliothèque, copiées dans le stockage du site. */
  installedFonts?: InstalledFont[];
  /** Réglages fins `--lf-*` lus par les composants publics (voir `site-css-vars.ts`). */
  cssVars?: Record<string, string>;
  /** CSS personnalisé administrateur, assaini côté serveur avant injection SSR. */
  customCss?: string;
}

/** Zone globale éditable d'un site (Full Site Editing / Template Parts). */
export type TemplatePartArea = 'header' | 'footer' | 'overlay';

export const TEMPLATE_PART_AREAS: readonly TemplatePartArea[] = ['header', 'footer', 'overlay'];

export function isTemplatePartArea(value: unknown): value is TemplatePartArea {
  return value === 'header' || value === 'footer' || value === 'overlay';
}

/** Zone globale stockée en base (brouillon + version publiée, comme une page). */
export interface TemplatePart {
  id: string;
  site_id: string;
  area: TemplatePartArea;
  title: string;
  content: import('./page.js').PageContent;
  published_content: import('./page.js').PageContent | null;
  status: 'draft' | 'published';
  created_at: string;
  updated_at: string;
}

/** Zones globales résolues pour le rendu public d'un site (`null` = gabarit par défaut). */
export interface SiteTemplateParts {
  header: import('./widget.js').Block[] | null;
  footer: import('./widget.js').Block[] | null;
  overlay: import('./widget.js').Block[] | null;
}

/** Fichier d'une police installée : un alphabet et un style. */
export interface InstalledFontFile {
  /** Alphabet Fontsource (`latin`, `latin-ext`). */
  subset: string;
  style: 'normal' | 'italic';
  /** Graisse fixe (`400`) ou étendue d'une police variable (`300 900`). */
  weight: string;
  /** Plage Unicode couverte par le fichier. */
  unicodeRange: string;
  /** Adresse du fichier, servie depuis le domaine du site (`/r2/...`). */
  url: string;
}

/** Police de la bibliothèque installée sur un site. */
export interface InstalledFont {
  /** Identifiant Fontsource (`darker-grotesque`). */
  id: string;
  family: string;
  category: string;
  variable: boolean;
  /** Version des fichiers copiés, pour qu'une réinstallation change leur adresse. */
  version: string;
  files: InstalledFontFile[];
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
  /** Interrupteur global de traduction du site (par défaut : actif si au moins une langue secondaire). */
  translationEnabled?: boolean;
  /** Langues secondaires du site, traduites et servies sous `/<langue>/`. */
  languages?: import('#lib/utils/site-settings.js').SiteLanguage[];
  /** Redirige automatiquement le visiteur vers `/<lang>/` selon la langue de son navigateur (`Accept-Language`). */
  autoDetectLanguage?: boolean;
  timezone?: string;
  dateStyle?: import('#lib/utils/site-settings.js').DateStyle;
  postsPerPage?: number;
  /** Destinataire des demandes du site ; vide = secret d'instance `INQUIRY_TO`. */
  inquiryEmail?: string;
  /** Commentaires des articles ouverts aux visiteurs (validés avant affichage). */
  comments?: boolean;
  /** Logo (image du site) affiché dans l'en-tête à la place du nom ; vide = le nom en texte. */
  logo?: string;
  /** Adresses des comptes sociaux, affichées en icônes dans le pied de page. */
  social?: Partial<Record<import('#lib/utils/social-links.js').SocialNetwork, string>>;
  /** Nom du site en très grand en bas du pied de page ; affiché par défaut. */
  footerWordmark?: boolean;
  /** Extensions intégrées récemment retirées, récupérables en un clic depuis l'onglet Supprimées. */
  trashedExtensions?: ExtensionId[];
  /** Métadonnées par extension intégrée sur ce site (date d'installation). */
  extensionMetadata?: Partial<Record<ExtensionId, { installedAt: string }>>;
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
  /** Extensions actives dont le sous-menu est retiré de la barre latérale. */
  sidebar_hidden_extensions: ExtensionId[];
  /** Écrans d'administration servis par un autre Worker sur le même hôte, ajoutés au menu. */
  linked_screens: LinkedScreen[];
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
  sidebar_hidden_extensions?: ExtensionId[];
  linked_screens?: LinkedScreen[];
  is_published?: boolean;
}
