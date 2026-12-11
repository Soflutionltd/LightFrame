/**
 * LIGHTFRAME - Page Type Definitions
 */

import type { Block } from './widget';

/** Page status */
export type PageStatus = 'draft' | 'published';

/** Page content structure */
export interface PageContent {
  blocks: Block[];
}

/** Page SEO settings */
/** Nature de la page pour les données structurées (absente = page ordinaire). */
export type PageSchemaType = 'person' | 'about' | 'contact';

export interface PageSEO {
  title?: string;
  description?: string;
  image?: string;
  noindex?: boolean;
  canonical?: string;
  schema_type?: PageSchemaType;
}

/**
 * Origine d'une version : ancien contenu en ligne gardé à la publication, enregistrement
 * manuel, brouillon remplacé par une restauration, état avant une série de modifications,
 * modifications qui n'ont pas pu être fusionnées, brouillon gardé automatiquement en cours d'édition.
 */
export type PageVersionKind = 'publish' | 'save' | 'restore' | 'initial' | 'recovery' | 'auto';

export const PAGE_VERSION_KINDS: readonly PageVersionKind[] = ['publish', 'save', 'restore', 'initial', 'recovery', 'auto'];

/** Un bloc touché par une écriture du brouillon, tel que le journal le garde. */
export interface PageChangeItem {
  id: string;
  component: string;
  excerpt: string;
  kind: 'added' | 'removed' | 'modified' | 'moved';
  /** Bloc modifié qui a aussi changé de place. */
  moved: boolean;
  /** Avant / après abrégés de chaque champ modifié. */
  fields: Array<{ key: string; before: string; after: string }>;
}

/** Ce qui attend une mise en ligne sur un site. */
export interface PendingChanges {
  pages: Array<{
    page_id: string;
    title: string;
    /** Adresse publique de la page ; null si elle n'en a pas. */
    path: string | null;
    /** `modified` : en ligne avec un brouillon différent. `never_published` : pas encore en ligne. */
    state: 'modified' | 'never_published';
    updated_at: string;
  }>;
  /** Styles du site modifiés en brouillon. */
  styles: boolean;
  /** Noms des menus modifiés ou créés en brouillon. */
  menus: string[];
  /** Empreinte de ce qui attend : elle change dès qu'un de ces brouillons est modifié. */
  stamp: string;
}

/** Une écriture du brouillon dans le journal de la page. */
export interface PageChange {
  id: string;
  page_id: string;
  created_at: string;
  /** Révision du brouillon après l'écriture. */
  revision: number;
  edited_by: string[];
  /** Les mêmes comptes avec leur nom, quand la route les a résolus. */
  editors?: PageEditor[];
  items: PageChangeItem[];
  /** Version qui garde le brouillon tel qu'il était juste avant cette écriture ; null s'il n'y en a pas. */
  before_version_id: string | null;
}

/** Compte nommé dans l'historique ou la confirmation de publication. */
export interface PageEditor {
  id: string;
  name: string;
  /** Écriture faite par un assistant IA pour ce compte. */
  assistant?: boolean;
}

/** Contenu gardé dans page_versions */
export interface PageVersion {
  id: string;
  page_id: string;
  content: PageContent;
  version_name: string | null;
  created_by: string | null;
  created_at: string;
  kind: PageVersionKind;
  /** Comptes à l'origine de ce contenu. */
  edited_by: string[];
  /** Les mêmes comptes avec leur nom, quand la route les a résolus. */
  editors?: PageEditor[];
}

/** Page data */
export interface Page {
  id: string;
  site_id: string;
  title: string;
  slug: string;
  /** Brouillon éditable (jamais servi tel quel au public) */
  content: PageContent;
  /** Snapshot public ; null tant que jamais publié */
  published_content?: PageContent | null;
  seo: PageSEO;
  is_homepage: boolean;
  /** Page sous laquelle celle-ci est rangée ; null à la racine. Son adresse commence par celle du parent. */
  parent_id?: string | null;
  status: PageStatus;
  /** Compteur du brouillon (D1) : absent quand le stockage ne le tient pas. */
  revision?: number;
  /** Mise en ligne programmée du brouillon (ISO, UTC) ; null sans programmation. */
  publish_at?: string | null;
  created_at: string;
  updated_at: string;
}

/** Page metadata without large block JSON payloads (`content` / `published_content`). */
export type PageSummary = Omit<Page, 'content' | 'published_content'>;

/** Create page payload */
export interface CreatePagePayload {
  site_id: string;
  title: string;
  slug: string;
  content?: PageContent;
  seo?: PageSEO;
  is_homepage?: boolean;
  /** Page parente ; l'adresse devient alors `<adresse du parent>/<dernier segment de slug>`. */
  parent_id?: string | null;
  status?: PageStatus;
}

/** Update page payload */
export interface UpdatePagePayload {
  title?: string;
  slug?: string;
  content?: PageContent;
  seo?: PageSEO;
  is_homepage?: boolean;
  /** Nouvelle page parente (`null` = racine) : l'adresse de la page et de ses sous-pages suit. */
  parent_id?: string | null;
  status?: PageStatus;
}
