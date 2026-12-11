/**
 * LIGHTFRAME - Database Adapter Interfaces
 * Contrats des adaptateurs : base D1 (`d1-adapter.ts`) et stockage R2 (`r2-adapter.ts`).
 */

import type {
  Site,
  CreateSitePayload,
  UpdateSitePayload,
  TemplatePart,
  TemplatePartArea
} from '#lib/types/site.js';
import type {
  Page,
  PageSummary,
  CreatePagePayload,
  UpdatePagePayload,
  PageContent,
  PageChange,
  PageVersion,
  PageVersionKind
} from '#lib/types/page.js';
import type { Profile } from '#lib/types/user.js';
import type {
  Post,
  CreatePostPayload,
  Collection,
  CollectionField,
  CollectionItem,
  Menu,
  MenuItem,
  Artwork,
  CreateArtworkPayload
} from '#lib/types/content.js';

// Re-export for convenience
export type {
  Site,
  Page,
  Profile,
  Post,
  Collection,
  CollectionItem,
  Menu,
  MenuItem,
  Artwork,
  CreateArtworkPayload
};

/** Œuvre exposée publiquement (rendu du widget ArtworkGrid). */
export interface PublicArtwork {
  title: string;
  artist: string;
  year: string;
  medium: string;
  image: string;
  status: string;
  /** Présents avec D1 uniquement : permettent le lien vers la fiche œuvre. */
  id?: string;
  slug?: string;
}

/** Œuvre complète pour sa fiche dédiée (/oeuvres/<slug>). */
export interface PublicArtworkDetail extends PublicArtwork {
  id: string;
  slug: string;
  dimensions: string;
  price: number | null;
  currency: string;
  description: string;
}

/** Media item from storage */
export interface MediaItemRecord {
  id: string;
  site_id: string;
  filename: string;
  original_name: string;
  url: string;
  type: string;
  size: number;
  /** `ladder` : échelle de largeurs avec laquelle les tailles réduites ont été fabriquées. */
  dimensions?: { width: number; height: number; ladder?: number } | null;
  /** Tailles réduites de l'image, de la plus étroite à la plus large. */
  variants?: Array<{ width: number; url: string }> | null;
  alt_text?: string;
  /** Dossier de la médiathèque où le fichier est rangé ; absent ou `null` : à la racine. */
  folder_id?: string | null;
  created_at: string;
}

/** Tailles réduites d'une image, fabriquées dans le navigateur de la personne qui l'envoie. */
export interface MediaVariantsInput {
  /** Dimensions de l'original. */
  width: number;
  height: number;
  variants: Array<{ width: number; file: File }>;
}

/** Réglages du site modifiés depuis la dernière publication. */
export interface SiteSettingsDrafts {
  styles: boolean;
  /** Noms des menus dont le brouillon diffère de la version en ligne. */
  menus: string[];
}

// ============================================
// DATABASE ADAPTER
// ============================================

/** Versions gardées par page ; les plus anciennes sont effacées au-delà. */
export const KEPT_PAGE_VERSIONS = 50;

/** Qui écrit le brouillon, et depuis quelle révision. */
export interface PageWriteOptions {
  /** Révision lue avant de modifier : l'écriture est refusée si le brouillon a changé depuis. */
  expectedRevision?: number;
  /** Compte à nommer dans l'historique et à la publication. */
  editorId?: string;
  /** Autres comptes à nommer : une écriture de la salle regroupe les modifications de plusieurs personnes. */
  coEditorIds?: string[];
}

/** Le brouillon a été modifié ailleurs depuis la révision annoncée. */
export class RevisionConflictError extends Error {
  constructor(readonly current: Page) {
    super('Le brouillon a été modifié depuis votre dernière lecture.');
    this.name = 'RevisionConflictError';
  }
}

/** Comptes qui ont modifié le brouillon, sans leur nom. */
export interface PageEditorIds {
  /** Depuis la dernière version gardée. */
  draft: string[];
  /** Depuis la dernière publication. */
  unpublished: string[];
}

export interface SavePageVersionOptions {
  createdBy?: string | null;
  kind: Extract<PageVersionKind, 'save' | 'recovery'>;
  /** Contenu à garder à la place du brouillon (modifications non fusionnées). */
  content?: PageContent;
}

export interface DatabaseAdapter {
  /** Adapter name for debugging */
  readonly name: string;

  // -- Sites --
  getSites(userId: string): Promise<Site[]>;
  getSite(id: string): Promise<Site | null>;
  getSiteBySlug(slug: string, publishedOnly?: boolean): Promise<Site | null>;
  /** Site « primaire » d'une instance mono-site (self-host). Le plus ancien. */
  getPrimarySite(): Promise<Site | null>;
  createSite(data: CreateSitePayload & { user_id: string }): Promise<Site>;
  updateSite(id: string, data: UpdateSitePayload): Promise<Site>;
  deleteSite(id: string): Promise<void>;
  isSlugAvailable(slug: string): Promise<boolean>;

  // -- Pages --
  getPages(siteId: string): Promise<Page[]>;
  /** Lightweight page list omitting `content` and `published_content` JSON blobs. */
  getPageSummaries(siteId: string): Promise<PageSummary[]>;
  getPage(id: string): Promise<Page | null>;
  getHomepage(siteId: string): Promise<Page | null>;
  getPageBySlug(siteId: string, slug: string): Promise<Page | null>;
  /** Œuvres publiées/vendues d'un site, triées par sort_order (pour ArtworkGrid). */
  getPublishedArtworks(siteId: string): Promise<PublicArtwork[]>;
  /**
   * Œuvre publiée par slug (ou par id, tant que les slugs ne sont pas générés),
   * pour la fiche publique. `null` si absente ou non publiée.
   */
  getPublishedArtworkBySlug(siteId: string, slug: string): Promise<PublicArtworkDetail | null>;
  /** Toutes les œuvres du site (admin CMS). */
  getArtworks(siteId: string): Promise<Artwork[]>;
  getArtwork(id: string): Promise<Artwork | null>;
  createArtwork(data: CreateArtworkPayload): Promise<Artwork>;
  updateArtwork(id: string, data: Partial<CreateArtworkPayload>): Promise<Artwork>;
  deleteArtwork(id: string): Promise<void>;
  /** Ordre manuel de la grille publique. */
  reorderArtworks(items: Array<{ id: string; sort_order: number }>): Promise<void>;
  createPage(data: CreatePagePayload): Promise<Page>;
  /** @throws RevisionConflictError si `expectedRevision` est périmée. */
  updatePage(id: string, data: UpdatePagePayload, opts?: PageWriteOptions): Promise<Page>;
  savePageContent(id: string, content: PageContent): Promise<void>;
  /** Publie le brouillon : snapshot l'ancien live dans page_versions, copie content → published_content */
  /** `expectedRevision` : refus (RevisionConflictError) si le brouillon n'est plus celui de cette révision. */
  publishPage(id: string, opts?: { createdBy?: string; versionName?: string; expectedRevision?: number }): Promise<Page>;
  unpublishPage(id: string): Promise<void>;
  /** Versions gardées, de la plus récente à la plus ancienne, sans les versions automatiques. */
  listPageVersions(pageId: string): Promise<PageVersion[]>;
  /** Journal des écritures du brouillon, de la plus récente à la plus ancienne. */
  listPageChanges(pageId: string, limit: number): Promise<PageChange[]>;
  /**
   * Garde le brouillon (ou `content`) comme version. `null` si la dernière version
   * a déjà ce contenu.
   */
  savePageVersion(pageId: string, opts: SavePageVersionOptions): Promise<PageVersion | null>;
  getPageEditorIds(pageId: string): Promise<PageEditorIds>;
  /** Reprend une version (ou la plus récente) dans le brouillon, sans publier. */
  revertPage(pageId: string, versionId?: string, opts?: PageWriteOptions): Promise<Page>;
  deletePage(id: string): Promise<void>;
  duplicatePage(id: string): Promise<Page>;

  // -- Posts / Blog --
  getPosts(siteId: string, status?: 'draft' | 'published'): Promise<Post[]>;
  getPost(id: string): Promise<Post | null>;
  createPost(data: CreatePostPayload): Promise<Post>;
  updatePost(id: string, data: Partial<CreatePostPayload>): Promise<Post>;
  deletePost(id: string): Promise<void>;

  // -- Collections --
  getCollections(siteId: string): Promise<Collection[]>;
  getCollection(id: string): Promise<Collection | null>;
  getCollectionBySlug(siteId: string, slug: string): Promise<Collection | null>;
  createCollection(siteId: string, name: string, slug: string, fields?: CollectionField[], options?: { description?: string; in_sidebar?: boolean }): Promise<Collection>;
  updateCollection(id: string, updates: Partial<Pick<Collection, 'name' | 'slug' | 'description' | 'fields' | 'in_sidebar'>>): Promise<void>;
  deleteCollection(id: string): Promise<void>;
  getCollectionItems(collectionId: string): Promise<CollectionItem[]>;
  createCollectionItem(collectionId: string, data: Record<string, unknown>, status?: CollectionItem['status']): Promise<CollectionItem>;
  updateCollectionItem(id: string, data: Record<string, unknown>, status?: CollectionItem['status']): Promise<void>;
  deleteCollectionItem(id: string): Promise<void>;

  // -- Menus --
  getMenus(siteId: string): Promise<Menu[]>;
  getMenu(id: string): Promise<Menu | null>;
  getMenuBySlug(siteId: string, slug: string): Promise<Menu | null>;
  /** Créé en brouillon (hors ligne jusqu'à `publishSiteSettings`) ; `online` le met en ligne tout de suite. */
  createMenu(siteId: string, name: string, slug: string, items?: MenuItem[], opts?: { online?: boolean }): Promise<Menu>;
  updateMenu(id: string, items: MenuItem[]): Promise<void>;
  deleteMenu(id: string): Promise<void>;

  // -- Template Parts (zones globales éditables : header, footer, overlay) --
  getTemplateParts(siteId: string): Promise<TemplatePart[]>;
  getTemplatePart(siteId: string, area: TemplatePartArea): Promise<TemplatePart | null>;
  upsertTemplatePart(
    siteId: string,
    area: TemplatePartArea,
    content: PageContent,
    opts?: { title?: string; publish?: boolean }
  ): Promise<TemplatePart>;
  publishTemplatePart(siteId: string, area: TemplatePartArea): Promise<TemplatePart | null>;
  deleteTemplatePart(siteId: string, area: TemplatePartArea): Promise<void>;

  // -- Publication des styles globaux et des menus --
  getSiteSettingsDrafts(siteId: string): Promise<SiteSettingsDrafts>;
  /** Met en ligne les brouillons de styles et de tous les menus du site. */
  publishSiteSettings(siteId: string): Promise<void>;
}

// ============================================
// STORAGE ADAPTER
// ============================================

export interface StorageAdapter {
  readonly name: string;

  upload(siteId: string, file: File): Promise<MediaItemRecord>;
  list(siteId: string): Promise<MediaItemRecord[]>;
  delete(id: string, filename: string): Promise<void>;
  updateAlt(id: string, altText: string): Promise<void>;
  /**
   * Remplace le binaire d'un média en conservant id + url (refs blocs inchangées).
   * Extension/type peuvent changer ; la clé R2 reste la même quand possible.
   */
  replace(id: string, file: File): Promise<MediaItemRecord>;
  /**
   * Enregistre les dimensions d'une image et ses tailles réduites, à la place des précédentes.
   * `null` si le média n'existe pas dans ce site.
   */
  setVariants(siteId: string, id: string, input: MediaVariantsInput): Promise<MediaItemRecord | null>;
  getPublicUrl(filename: string): string;
}
