/**
 * LIGHTFRAME - Types du contenu des sites : œuvres, articles, collections, menus.
 * Lus et écrits par l'adaptateur D1 (`#lib/db/d1-adapter.js`) et les routes `/api/sites/…`.
 */

import type { RichDoc } from '#lib/utils/rich-text.js';
import type { PostDraft } from '#lib/utils/post-draft.js';

export type ArtworkStatus = 'draft' | 'published' | 'sold';

export interface Artwork {
  id: string;
  site_id: string;
  title: string;
  artist: string;
  year?: string;
  medium?: string;
  dimensions?: string;
  price?: number;
  currency?: string;
  description?: string;
  featured_image?: string;
  status: ArtworkStatus;
  sort_order?: number | null;
  published_at?: string;
  created_at: string;
  updated_at: string;
  /** URL de la fiche publique, dérivée du titre. */
  slug?: string;
  /** Item de la collection « artists » rattaché, quand il existe. */
  artist_id?: string | null;
}

export interface CreateArtworkPayload {
  site_id: string;
  title: string;
  artist?: string;
  year?: string;
  medium?: string;
  dimensions?: string;
  price?: number | null;
  currency?: string;
  description?: string;
  featured_image?: string;
  status?: ArtworkStatus;
  /** Laisser vide : dérivé du titre à la création. */
  slug?: string;
  artist_id?: string | null;
}

export interface Post {
  id: string;
  site_id: string;
  title: string;
  slug: string;
  /** Texte seul de l'article. */
  content: string;
  /** Corps structuré par l'éditeur riche ; absent pour un article en texte brut. */
  content_doc?: RichDoc | null;
  excerpt?: string;
  featured_image?: string;
  category?: string;
  tags: string[];
  author_id?: string;
  status: 'draft' | 'published';
  published_at?: string;
  /** Modifications d'un article en ligne pas encore publiées (D1). */
  draft?: PostDraft | null;
  /** Compteur des écritures (D1) : une écriture partie d'une révision périmée est refusée. */
  revision?: number;
  created_at: string;
  updated_at: string;
}

export interface CreatePostPayload {
  site_id: string;
  title: string;
  slug: string;
  /** Texte seul. Écrit sans `content_doc`, il remplace le corps structuré. */
  content?: string;
  /** Corps structuré : son texte seul remplace alors `content`. */
  content_doc?: RichDoc | null;
  excerpt?: string;
  featured_image?: string;
  category?: string;
  tags?: string[];
  status?: 'draft' | 'published';
  /** Date de publication (ISO). Future, elle programme l'article : il paraît à cette date. */
  published_at?: string | null;
}

export interface CollectionField {
  key: string;
  label: string;
  type: 'text' | 'textarea' | 'number' | 'boolean' | 'image' | 'date' | 'select' | 'rich-text';
  required?: boolean;
  options?: string[];
  default?: unknown;
}

export interface Collection {
  id: string;
  site_id: string;
  name: string;
  slug: string;
  description: string;
  fields: CollectionField[];
  /** Épinglée directement dans le menu latéral de l'admin et la palette ⌘K. */
  in_sidebar?: boolean;
  created_at: string;
  updated_at: string;
}

export interface CollectionItem {
  id: string;
  collection_id: string;
  data: Record<string, unknown>;
  status: 'draft' | 'published';
  created_at: string;
  updated_at: string;
}

export interface MenuItem {
  id: string;
  label: string;
  url: string;
  children?: MenuItem[];
}

export interface Menu {
  id: string;
  site_id: string;
  name: string;
  slug: string;
  items: MenuItem[];
  /** Liens en ligne quand ils diffèrent du brouillon `items` ; null = identiques. */
  published_items?: MenuItem[] | null;
  created_at: string;
  updated_at: string;
}
