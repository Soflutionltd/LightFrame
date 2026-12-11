/**
 * LIGHTFRAME - Cloudflare D1 Database Adapter (store primaire)
 *
 * Modèle self-host : D1 (SQLite à l'edge) est la **source de vérité**
 * en lecture ET écriture. Aucune dépendance Supabase Cloud.
 * Server-only : nécessite le binding D1 via `env` de `cloudflare:workers` (Workers/wrangler).
 *
 * Schéma : voir migrations/0001_init.sql
 */

import type { PostDraft } from '#lib/utils/post-draft.js';
import type {
  DatabaseAdapter,
  PublicArtwork,
  PublicArtworkDetail,
  Artwork,
  CreateArtworkPayload,
  SiteSettingsDrafts,
  PageWriteOptions,
  PageEditorIds,
  SavePageVersionOptions
} from './types';
import { KEPT_PAGE_VERSIONS, RevisionConflictError } from './types';
import { AUTO_VERSION_INTERVAL_MS, JOURNAL_KEPT_MS, autoVersionsToDrop, journalItems } from './page-journal';
import { uniqueSlug } from '#lib/utils/slug.js';
import { PageTreeError, assertParentAllowed, descendantsOf, leafSlug, slugUnder, slugsAfterRemoval, type TreePage } from '#lib/utils/page-tree.js';
import { artworkUrlPath, pageUrlPath, publicPostPath, redirectMovedPath } from './redirects';
import type { ArtworkStatus } from '#lib/types/content.js';
import type {
  Site,
  SiteSettings,
  CreateSitePayload,
  UpdateSitePayload,
  TemplatePart,
  TemplatePartArea
} from '#lib/types/site.js';
import { parseExtensions, type ExtensionId } from '#lib/extensions/index.js';
import { parseLinkedScreens, validateLinkedScreens, type LinkedScreen } from '#lib/extensions/linked-screens.js';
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
import { PAGE_VERSION_KINDS } from '#lib/types/page.js';
import type { Post, CreatePostPayload } from '#lib/types/content.js';
import { parseStoredRichDoc, richDocToPlain, type RichDoc } from '#lib/utils/rich-text.js';
import type { Collection, CollectionField, CollectionItem } from '#lib/types/content.js';
import type { Menu, MenuItem } from '#lib/types/content.js';

// -- Minimal D1 typing (évite la dépendance au type global D1Database) --
interface D1PreparedStatement {
  bind(...values: unknown[]): D1PreparedStatement;
  first<T = Record<string, unknown>>(): Promise<T | null>;
  all<T = Record<string, unknown>>(): Promise<{ results?: T[] }>;
  run(): Promise<unknown>;
}

/** Lignes touchées par une écriture : `meta.changes` sur D1, `changes` sur le SQLite des tests. */
export function changedRows(result: unknown): number {
  const outcome = result as { meta?: { changes?: unknown }; changes?: unknown } | null;
  const changes = outcome?.meta?.changes ?? outcome?.changes;
  if (typeof changes !== 'number') {
    throw new Error('La base ne dit pas combien de lignes ont été modifiées : contrôle de révision impossible.');
  }
  return changes;
}

/** Liste de comptes stockée en JSON ; une valeur illisible vaut liste vide. */
function parseIds(raw: unknown): string[] {
  if (typeof raw !== 'string' || !raw) return [];
  try {
    const value: unknown = JSON.parse(raw);
    return Array.isArray(value) ? value.filter((id): id is string => typeof id === 'string' && id.length > 0) : [];
  } catch {
    return [];
  }
}

function withId(ids: string[], id: string | null | undefined): string[] {
  return id && !ids.includes(id) ? [...ids, id] : ids;
}

/**
 * Colonnes du corps d'un article. Un corps structuré fixe aussi son texte seul ; un
 * texte seul écrit sans lui (API, MCP) retire le corps structuré, devenu faux.
 * `undefined` : colonne à laisser telle quelle.
 */
function postBody(data: { content?: string; content_doc?: RichDoc | null }): {
  content?: string;
  contentDoc?: string | null;
} {
  if (data.content_doc) {
    return { content: richDocToPlain(data.content_doc), contentDoc: JSON.stringify(data.content_doc) };
  }
  if (data.content !== undefined) return { content: data.content, contentDoc: null };
  return data.content_doc === null ? { contentDoc: null } : {};
}

function versionKind(row: Row): PageVersionKind {
  const kind = row.kind as PageVersionKind;
  if (PAGE_VERSION_KINDS.includes(kind)) return kind;
  return String(row.version_name ?? '').startsWith('pre-re') ? 'restore' : 'publish';
}
export interface D1Like {
  prepare(query: string): D1PreparedStatement;
}

type Row = Record<string, unknown>;

const nowIso = () => new Date().toISOString();

/** Brouillon d'article enregistré (JSON) ; null si absent ou illisible. */
function parseDraft(raw: unknown): PostDraft | null {
  if (typeof raw !== 'string' || !raw) return null;
  const parsed: unknown = JSON.parse(raw);
  return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as PostDraft) : null;
}
const uid = () => crypto.randomUUID();

/** Forme canonique d'un contenu de page, pour comparer sans dépendre de l'ordre des clés ni des espaces. */
function canonicalJson(raw: unknown): string | null {
  if (raw === null || raw === undefined || raw === '') return null;
  const sortKeys = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(sortKeys);
    if (value && typeof value === 'object') {
      return Object.fromEntries(
        Object.keys(value as Row).sort().map((key) => [key, sortKeys((value as Row)[key])])
      );
    }
    return value;
  };
  return JSON.stringify(sortKeys(typeof raw === 'string' ? JSON.parse(raw) : raw));
}

function mapArtworkRow(r: Row): Artwork {
  return {
    id: String(r.id),
    site_id: String(r.site_id),
    title: String(r.title ?? ''),
    slug: r.slug != null ? String(r.slug) : '',
    artist: r.artist != null ? String(r.artist) : '',
    artist_id: r.artist_id != null ? String(r.artist_id) : null,
    year: r.year != null ? String(r.year) : '',
    medium: r.medium != null ? String(r.medium) : '',
    dimensions: r.dimensions != null ? String(r.dimensions) : '',
    price: typeof r.price === 'number' ? r.price : r.price != null ? Number(r.price) : undefined,
    currency: r.currency != null ? String(r.currency) : 'EUR',
    description: r.description != null ? String(r.description) : '',
    featured_image: r.featured_image != null ? String(r.featured_image) : '',
    status: String(r.status ?? 'draft') as ArtworkStatus,
    sort_order: r.sort_order == null ? null : Number(r.sort_order),
    published_at: r.published_at != null ? String(r.published_at) : undefined,
    created_at: String(r.created_at ?? ''),
    updated_at: String(r.updated_at ?? '')
  };
}

/** Nouvelle adresse d'une sous-page quand son parent bouge. */
interface PageMove {
  id: string;
  from: string;
  to: string;
  published: boolean;
}

export class D1DatabaseAdapter implements DatabaseAdapter {
  readonly name = 'd1';
  private db: D1Like;

  constructor(d1Binding: D1Like) {
    this.db = d1Binding;
  }

  // ============================================
  // SITES
  // ============================================
  async getSites(userId: string): Promise<Site[]> {
    const { results } = await this.db
      .prepare(
        `SELECT * FROM sites
         WHERE user_id = ? OR id IN (SELECT site_id FROM site_members WHERE user_id = ?)
         ORDER BY updated_at DESC`
      )
      .bind(userId, userId)
      .all<Row>();
    return (results || []).map(this.parseSite);
  }

  async getSite(id: string): Promise<Site | null> {
    const row = await this.db.prepare('SELECT * FROM sites WHERE id = ?').bind(id).first<Row>();
    return row ? this.parseSite(row) : null;
  }

  async getSiteBySlug(slug: string, publishedOnly = false): Promise<Site | null> {
    const sql = publishedOnly
      ? 'SELECT * FROM sites WHERE slug = ? AND is_published = 1'
      : 'SELECT * FROM sites WHERE slug = ?';
    const row = await this.db.prepare(sql).bind(slug).first<Row>();
    return row ? this.parseSite(row) : null;
  }

  async getPrimarySite(): Promise<Site | null> {
    const row = await this.db
      .prepare('SELECT * FROM sites ORDER BY created_at ASC LIMIT 1')
      .first<Row>();
    return row ? this.parseSite(row) : null;
  }

  async createSite(data: CreateSitePayload & { user_id: string }): Promise<Site> {
    const id = uid();
    const ts = nowIso();
    await this.db
      .prepare(
        `INSERT INTO sites (id, user_id, name, slug, custom_domain, favicon_url, global_styles, seo_defaults, is_published, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)`
      )
      .bind(
        id,
        data.user_id,
        data.name,
        data.slug,
        data.custom_domain ?? null,
        data.favicon_url ?? null,
        JSON.stringify(data.global_styles ?? {}),
        JSON.stringify(data.seo_defaults ?? {}),
        ts,
        ts
      )
      .run();
    return (await this.getSite(id))!;
  }

  async updateSite(id: string, data: UpdateSitePayload): Promise<Site> {
    const sets: string[] = [];
    const vals: unknown[] = [];
    const push = (col: string, val: unknown) => {
      sets.push(`${col} = ?`);
      vals.push(val);
    };
    if (data.name !== undefined) push('name', data.name);
    if (data.slug !== undefined) push('slug', data.slug);
    if (data.custom_domain !== undefined) push('custom_domain', data.custom_domain);
    if (data.favicon_url !== undefined) push('favicon_url', data.favicon_url);
    if (data.global_styles !== undefined) {
      // SQLite évalue la partie droite sur l'ancienne ligne : la version en ligne est figée avant l'écrasement.
      sets.push('published_global_styles = COALESCE(published_global_styles, global_styles)');
      push('global_styles', JSON.stringify(data.global_styles));
    }
    if (data.seo_defaults !== undefined) push('seo_defaults', JSON.stringify(data.seo_defaults));
    if (data.settings !== undefined) push('settings', JSON.stringify(data.settings));
    if (data.extensions !== undefined) push('extensions', JSON.stringify(parseExtensions(data.extensions)));
    if (data.sidebar_hidden_extensions !== undefined) {
      push('sidebar_hidden_extensions', JSON.stringify(parseExtensions(data.sidebar_hidden_extensions)));
    }
    if (data.linked_screens !== undefined) push('linked_screens', JSON.stringify(validateLinkedScreens(data.linked_screens)));
    if (data.is_published !== undefined) {
      push('is_published', data.is_published ? 1 : 0);
      push('published_at', data.is_published ? nowIso() : null);
    }
    push('updated_at', nowIso());
    vals.push(id);
    await this.db.prepare(`UPDATE sites SET ${sets.join(', ')} WHERE id = ?`).bind(...vals).run();
    return (await this.getSite(id))!;
  }

  async deleteSite(id: string): Promise<void> {
    // Cascade applicatif (D1 n'applique pas les FK par défaut)
    await this.db.prepare('DELETE FROM media_folders WHERE site_id = ?').bind(id).run();
    await this.db.prepare('DELETE FROM preview_revocations WHERE site_id = ?').bind(id).run();
    await this.db.prepare('DELETE FROM artworks WHERE site_id = ?').bind(id).run();
    await this.db.prepare('DELETE FROM media WHERE site_id = ?').bind(id).run();
    await this.db.prepare('DELETE FROM comments WHERE site_id = ?').bind(id).run();
    await this.db.prepare('DELETE FROM post_versions WHERE site_id = ?').bind(id).run();
    await this.db.prepare('DELETE FROM posts WHERE site_id = ?').bind(id).run();
    await this.db.prepare('DELETE FROM menus WHERE site_id = ?').bind(id).run();
    await this.db.prepare('DELETE FROM template_parts WHERE site_id = ?').bind(id).run();
    await this.db
      .prepare(
        'DELETE FROM collection_items WHERE collection_id IN (SELECT id FROM collections WHERE site_id = ?)'
      )
      .bind(id)
      .run();
    await this.db.prepare('DELETE FROM collections WHERE site_id = ?').bind(id).run();
    await this.db
      .prepare('DELETE FROM page_versions WHERE page_id IN (SELECT id FROM pages WHERE site_id = ?)')
      .bind(id)
      .run();
    await this.db.prepare('DELETE FROM page_changes WHERE site_id = ?').bind(id).run();
    await this.db.prepare('DELETE FROM page_comments WHERE site_id = ?').bind(id).run();
    await this.db.prepare('DELETE FROM assistant_briefs WHERE site_id = ?').bind(id).run();
    await this.db.prepare('DELETE FROM assistant_notes WHERE site_id = ?').bind(id).run();
    await this.db.prepare('DELETE FROM assistant_site_grants WHERE site_id = ?').bind(id).run();
    // Un lien public de comparaison de vitesse ne survit pas à son site.
    await this.db.prepare('DELETE FROM speed_shares WHERE site_id = ?').bind(id).run();
    await this.db.prepare('DELETE FROM pages WHERE site_id = ?').bind(id).run();
    await this.db.prepare('DELETE FROM sites WHERE id = ?').bind(id).run();
  }

  async isSlugAvailable(slug: string): Promise<boolean> {
    const row = await this.db.prepare('SELECT 1 AS x FROM sites WHERE slug = ?').bind(slug).first<Row>();
    return !row;
  }

  // ============================================
  // PAGES
  // ============================================
  async getPages(siteId: string): Promise<Page[]> {
    const { results } = await this.db
      .prepare('SELECT * FROM pages WHERE site_id = ? ORDER BY updated_at DESC')
      .bind(siteId)
      .all<Row>();
    return (results || []).map(this.parsePage);
  }

  async getPageSummaries(siteId: string): Promise<PageSummary[]> {
    const { results } = await this.db
      .prepare(
        `SELECT id, site_id, title, slug, seo, is_homepage, parent_id, status, revision, publish_at, created_at, updated_at
         FROM pages WHERE site_id = ? ORDER BY updated_at DESC`
      )
      .bind(siteId)
      .all<Row>();
    return (results || []).map(this.parsePageSummary);
  }

  async getPage(id: string): Promise<Page | null> {
    const row = await this.db.prepare('SELECT * FROM pages WHERE id = ?').bind(id).first<Row>();
    return row ? this.parsePage(row) : null;
  }

  async getHomepage(siteId: string): Promise<Page | null> {
    const row = await this.db
      .prepare(
        "SELECT * FROM pages WHERE site_id = ? AND is_homepage = 1 ORDER BY status = 'published' DESC, updated_at DESC LIMIT 1"
      )
      .bind(siteId)
      .first<Row>();
    return row ? this.parsePage(row) : null;
  }

  async getPageBySlug(siteId: string, slug: string): Promise<Page | null> {
    const row = await this.db
      .prepare('SELECT * FROM pages WHERE site_id = ? AND slug = ?')
      .bind(siteId, slug)
      .first<Row>();
    return row ? this.parsePage(row) : null;
  }

  async getPublishedArtworks(siteId: string): Promise<PublicArtwork[]> {
    const { results } = await this.db
      .prepare(
        `SELECT id, slug, title, artist, year, medium, featured_image, status
         FROM artworks
         WHERE site_id = ? AND status IN ('published','sold')
         ORDER BY sort_order IS NULL, sort_order ASC, created_at ASC`
      )
      .bind(siteId)
      .all<Row>();
    return (results ?? []).map((r) => ({
      id: String(r.id),
      slug: r.slug != null ? String(r.slug) : '',
      title: String(r.title ?? ''),
      artist: r.artist != null ? String(r.artist) : '',
      year: r.year != null ? String(r.year) : '',
      medium: r.medium != null ? String(r.medium) : '',
      image: r.featured_image != null ? String(r.featured_image) : '',
      status: r.status != null ? String(r.status) : 'published'
    }));
  }

  async getPublishedArtworkBySlug(
    siteId: string,
    slug: string
  ): Promise<PublicArtworkDetail | null> {
    if (!slug) return null;

    // `id` accepté en second recours : les fiches restent accessibles avant que
    // les slugs des œuvres existantes n'aient été générés.
    const row = await this.db
      .prepare(
        `SELECT id, slug, title, artist, year, medium, dimensions, price, currency,
                description, featured_image, status
         FROM artworks
         WHERE site_id = ? AND status IN ('published','sold') AND (slug = ? OR id = ?)
         LIMIT 1`
      )
      .bind(siteId, slug, slug)
      .first<Row>();

    if (!row) return null;

    return {
      id: String(row.id),
      slug: row.slug != null ? String(row.slug) : '',
      title: String(row.title ?? ''),
      artist: row.artist != null ? String(row.artist) : '',
      year: row.year != null ? String(row.year) : '',
      medium: row.medium != null ? String(row.medium) : '',
      dimensions: row.dimensions != null ? String(row.dimensions) : '',
      price: row.price == null ? null : Number(row.price),
      currency: row.currency != null ? String(row.currency) : 'EUR',
      description: row.description != null ? String(row.description) : '',
      image: row.featured_image != null ? String(row.featured_image) : '',
      status: row.status != null ? String(row.status) : 'published'
    };
  }

  async getArtworks(siteId: string): Promise<Artwork[]> {
    const { results } = await this.db
      .prepare(
        `SELECT * FROM artworks
         WHERE site_id = ?
         ORDER BY sort_order IS NULL, sort_order ASC, created_at ASC`
      )
      .bind(siteId)
      .all<Row>();
    return (results ?? []).map(mapArtworkRow);
  }

  async getArtwork(id: string): Promise<Artwork | null> {
    const row = await this.db
      .prepare(`SELECT * FROM artworks WHERE id = ?`)
      .bind(id)
      .first<Row>();
    return row ? mapArtworkRow(row) : null;
  }

  /** Slug libre pour ce site, dérivé du titre. */
  private async nextArtworkSlug(siteId: string, title: string, base?: string): Promise<string> {
    const { results } = await this.db
      .prepare(`SELECT slug FROM artworks WHERE site_id = ? AND slug <> ''`)
      .bind(siteId)
      .all<{ slug: string }>();
    const taken = (results ?? []).map((r) => String(r.slug));
    return uniqueSlug(base?.trim() || title, taken);
  }

  async createArtwork(data: CreateArtworkPayload): Promise<Artwork> {
    const id = uid();
    const ts = nowIso();
    const status = data.status ?? 'draft';
    const slug = await this.nextArtworkSlug(data.site_id, data.title, data.slug);

    await this.db
      .prepare(
        `INSERT INTO artworks
           (id, site_id, title, slug, artist, artist_id, year, medium, dimensions, price,
            currency, description, featured_image, status, sort_order, published_at,
            created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?)`
      )
      .bind(
        id,
        data.site_id,
        data.title,
        slug,
        data.artist ?? '',
        data.artist_id ?? null,
        data.year ?? '',
        data.medium ?? '',
        data.dimensions ?? '',
        data.price ?? null,
        data.currency ?? 'EUR',
        data.description ?? '',
        data.featured_image ?? '',
        status,
        status === 'published' ? ts : null,
        ts,
        ts
      )
      .run();

    const created = await this.getArtwork(id);
    if (!created) throw new Error('Création de l’œuvre échouée.');
    return created;
  }

  async updateArtwork(id: string, data: Partial<CreateArtworkPayload>): Promise<Artwork> {
    const current = await this.getArtwork(id);
    if (!current) throw new Error('Œuvre introuvable.');

    const sets: string[] = [];
    const values: unknown[] = [];
    const push = (column: string, value: unknown) => {
      sets.push(`${column} = ?`);
      values.push(value);
    };

    if (data.title !== undefined) push('title', data.title);
    if (data.artist !== undefined) push('artist', data.artist);
    if (data.artist_id !== undefined) push('artist_id', data.artist_id);
    if (data.year !== undefined) push('year', data.year);
    if (data.medium !== undefined) push('medium', data.medium);
    if (data.dimensions !== undefined) push('dimensions', data.dimensions);
    if (data.price !== undefined) push('price', data.price ?? null);
    if (data.currency !== undefined) push('currency', data.currency);
    if (data.description !== undefined) push('description', data.description);
    if (data.featured_image !== undefined) push('featured_image', data.featured_image);
    if (data.status !== undefined) {
      push('status', data.status);
      // La date de publication n'est posée qu'une fois, à la première mise en ligne.
      if (data.status === 'published' && !current.published_at) push('published_at', nowIso());
    }

    // Le slug ne bouge pas tout seul : une URL publique déjà partagée doit rester valable.
    const wantsSlug = data.slug !== undefined ? data.slug.trim() : '';
    if (wantsSlug || !current.slug) {
      const title = data.title ?? current.title;
      const { results } = await this.db
        .prepare(`SELECT slug FROM artworks WHERE site_id = ? AND slug <> '' AND id <> ?`)
        .bind(current.site_id, id)
        .all<{ slug: string }>();
      push('slug', uniqueSlug(wantsSlug || title, (results ?? []).map((r) => String(r.slug))));
    }

    push('updated_at', nowIso());
    values.push(id);

    await this.db
      .prepare(`UPDATE artworks SET ${sets.join(', ')} WHERE id = ?`)
      .bind(...values)
      .run();

    const updated = await this.getArtwork(id);
    if (!updated) throw new Error('Œuvre introuvable après mise à jour.');
    if (current.status !== 'draft' && current.slug && updated.slug && current.slug !== updated.slug) {
      await redirectMovedPath(
        this.db,
        current.site_id,
        artworkUrlPath(current.slug),
        artworkUrlPath(updated.slug)
      );
    }
    return updated;
  }

  async deleteArtwork(id: string): Promise<void> {
    await this.db.prepare('DELETE FROM artworks WHERE id = ?').bind(id).run();
  }

  async reorderArtworks(items: Array<{ id: string; sort_order: number }>): Promise<void> {
    const ts = nowIso();
    for (const item of items) {
      await this.db
        .prepare('UPDATE artworks SET sort_order = ?, updated_at = ? WHERE id = ?')
        .bind(item.sort_order, ts, item.id)
        .run();
    }
  }

  async createPage(data: CreatePagePayload): Promise<Page> {
    const id = uid();
    const ts = nowIso();
    const draft = data.content ?? { blocks: [] };
    const status = data.status ?? 'draft';
    const published = status === 'published' ? JSON.stringify(draft) : null;
    const parentId = data.parent_id ?? null;
    let slug = data.slug;
    if (parentId) {
      // Sous-page : l'adresse commence par celle du parent.
      const tree = await this.siteTree(data.site_id);
      assertParentAllowed(tree, null, parentId, Boolean(data.is_homepage));
      slug = slugUnder(tree.find((page) => page.id === parentId)!.slug, data.slug);
      if (tree.some((page) => page.slug === slug)) throw new PageTreeError('slug_taken', slug);
    }
    await this.db
      .prepare(
        `INSERT INTO pages (id, site_id, title, slug, content, published_content, seo, is_homepage, parent_id, status, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(
        id,
        data.site_id,
        data.title,
        slug,
        JSON.stringify(draft),
        published,
        JSON.stringify(data.seo ?? {}),
        data.is_homepage ? 1 : 0,
        parentId,
        status,
        ts,
        ts
      )
      .run();
    if (data.is_homepage && status === 'published') await this.demoteOtherHomepages(data.site_id, id);
    return (await this.getPage(id))!;
  }

  /**
   * Une seule page d'accueil par site : l'ancienne redevient une page ordinaire. Appelé seulement
   * quand la nouvelle est publiée, sinon l'adresse « / » du site renverrait une 404.
   */
  private async demoteOtherHomepages(siteId: string, keepId: string): Promise<void> {
    const { results } = await this.db
      .prepare('SELECT slug FROM pages WHERE site_id = ? AND id <> ? AND is_homepage = 1')
      .bind(siteId, keepId)
      .all<{ slug: string }>();
    if (!results?.length) return;
    await this.db
      .prepare('UPDATE pages SET is_homepage = 0, updated_at = ? WHERE site_id = ? AND id <> ? AND is_homepage = 1')
      .bind(nowIso(), siteId, keepId)
      .run();
    // L'ancienne page d'accueil retrouve son adresse : une redirection qui en partait la masquerait.
    for (const { slug } of results) {
      const path = pageUrlPath({ slug, is_homepage: false });
      if (path) await this.db.prepare('DELETE FROM redirects WHERE site_id = ? AND from_path = ?').bind(siteId, path).run();
    }
  }

  async updatePage(id: string, data: UpdatePagePayload, opts: PageWriteOptions = {}): Promise<Page> {
    // status=published doit passer par publishPage (versioning)
    if (data.status === 'published') {
      const { status: _s, ...rest } = data;
      if (Object.keys(rest).length > 0) {
        await this.updatePage(id, rest, opts);
      }
      return this.publishPage(id, { createdBy: opts.editorId });
    }

    const row = await this.db.prepare('SELECT * FROM pages WHERE id = ?').bind(id).first<Row>();
    if (!row) throw new Error('Page not found');
    const before = this.parsePage(row);
    if (opts.expectedRevision !== undefined && opts.expectedRevision !== before.revision) {
      throw new RevisionConflictError(before);
    }
    // Le brouillon d'avant l'écriture, tel qu'il est lu ici : c'est lui que le journal garde.
    const rowBefore = { ...row };
    const placement = await this.placePage(before, data);

    const sets: string[] = [];
    const vals: unknown[] = [];
    const push = (col: string, val: unknown) => {
      sets.push(`${col} = ?`);
      vals.push(val);
    };
    if (data.title !== undefined) push('title', data.title);
    if (placement && placement.slug !== before.slug) push('slug', placement.slug);
    if (placement && placement.parentId !== (before.parent_id ?? null)) push('parent_id', placement.parentId);
    if (data.content !== undefined) push('content', JSON.stringify(data.content));
    if (data.seo !== undefined) push('seo', JSON.stringify(data.seo));
    if (data.is_homepage !== undefined) push('is_homepage', data.is_homepage ? 1 : 0);
    if (data.status !== undefined) push('status', data.status);
    const draftEditors = parseIds(row.draft_editors);
    const editors = [opts.editorId, ...(opts.coEditorIds ?? [])].filter((editor) => editor !== undefined);
    let keptBefore: string | null = null;
    if (editors.length > 0 && sets.length > 0) {
      // Premier changement depuis la dernière version : l'état de départ reste récupérable.
      if (data.content !== undefined && draftEditors.length === 0) keptBefore = await this.keepStartingDraft(row);
      push('draft_editors', JSON.stringify(editors.reduce(withId, draftEditors)));
      push('unpublished_editors', JSON.stringify(editors.reduce(withId, parseIds(row.unpublished_editors))));
    }
    push('updated_at', nowIso());
    sets.push('revision = revision + 1');

    // La révision est revérifiée dans l'écriture elle-même : deux requêtes simultanées ne passent pas toutes les deux.
    const guarded = opts.expectedRevision !== undefined;
    if (guarded) vals.push(opts.expectedRevision);
    vals.push(id);
    const result = await this.db
      .prepare(`UPDATE pages SET ${sets.join(', ')} WHERE ${guarded ? 'revision = ? AND ' : ''}id = ?`)
      .bind(...vals)
      .run();
    if (guarded && changedRows(result) === 0) {
      const current = await this.getPage(id);
      if (!current) throw new Error('Page not found');
      throw new RevisionConflictError(current);
    }

    const after = (await this.getPage(id))!;
    if (data.content !== undefined) await this.recordDraftChange(rowBefore, before, after, editors, keptBefore);
    if (data.is_homepage && after.status === 'published') await this.demoteOtherHomepages(after.site_id, id);
    if (before.status === 'published' && after.status === 'published') {
      await redirectMovedPath(this.db, after.site_id, pageUrlPath(before), pageUrlPath(after));
    }
    if (placement) await this.moveDescendants(after.site_id, placement.descendants);
    return after;
  }

  /** Pages d'un site, réduites à ce que l'arborescence lit. */
  private async siteTree(siteId: string): Promise<Array<TreePage & { status: string }>> {
    const { results } = await this.db
      .prepare('SELECT id, slug, is_homepage, parent_id, status FROM pages WHERE site_id = ?')
      .bind(siteId)
      .all<Row>();
    return (results ?? []).map((row) => ({
      id: String(row.id),
      slug: String(row.slug ?? ''),
      is_homepage: Boolean(row.is_homepage),
      parent_id: typeof row.parent_id === 'string' ? row.parent_id : null,
      status: String(row.status)
    }));
  }

  /**
   * Place une page modifiée dans l'arborescence : son adresse (début imposé par le parent), son
   * parent, et la nouvelle adresse de chacune de ses sous-pages. `null` si ni l'adresse, ni le
   * parent, ni le statut de page d'accueil ne changent. Lève `PageTreeError` avant toute écriture.
   */
  private async placePage(
    before: Page,
    data: UpdatePagePayload
  ): Promise<{ slug: string; parentId: string | null; descendants: PageMove[] } | null> {
    if (data.slug === undefined && data.parent_id === undefined && data.is_homepage === undefined) return null;
    const tree = await this.siteTree(before.site_id);
    const parentId = data.parent_id !== undefined ? data.parent_id : (before.parent_id ?? null);
    const homepage = data.is_homepage ?? before.is_homepage;
    assertParentAllowed(tree, before.id, parentId, homepage);
    if (homepage && tree.some((page) => page.parent_id === before.id)) throw new PageTreeError('parent_homepage');

    let slug = data.slug ?? before.slug;
    if (parentId) slug = slugUnder(tree.find((page) => page.id === parentId)!.slug, slug);
    // Remontée à la racine sans nouvelle adresse : la page garde son dernier segment.
    else if (data.parent_id === null && data.slug === undefined && before.parent_id) slug = leafSlug(before.slug);

    const newSlugs = new Map<string, string>([[before.id, slug]]);
    const descendants = descendantsOf(tree, before.id).map((page) => {
      const to = slugUnder(newSlugs.get(page.parent_id as string) as string, page.slug);
      newSlugs.set(page.id, to);
      return { id: page.id, from: page.slug, to, published: page.status === 'published' };
    });
    // Une adresse déjà portée par une autre page refuse tout le déplacement, avant la moindre écriture.
    for (const [movedId, movedSlug] of newSlugs) {
      if (tree.some((page) => page.slug === movedSlug && page.id !== movedId)) throw new PageTreeError('slug_taken', movedSlug);
    }
    return { slug, parentId, descendants: descendants.filter((page) => page.from !== page.to) };
  }

  /** Les sous-pages suivent l'adresse de leur parent ; une sous-page en ligne garde l'ancienne en redirection. */
  private async moveDescendants(siteId: string, moves: PageMove[]): Promise<void> {
    const ts = nowIso();
    for (const move of moves) {
      await this.db.prepare('UPDATE pages SET slug = ?, updated_at = ? WHERE id = ?').bind(move.to, ts, move.id).run();
      if (move.published) {
        await redirectMovedPath(this.db, siteId, pageUrlPath({ slug: move.from, is_homepage: false }), pageUrlPath({ slug: move.to, is_homepage: false }));
      }
    }
  }

  /**
   * Garde le brouillon tel qu'il était avant une série de modifications, s'il n'existe
   * ni en ligne ni dans une version déjà gardée. Rend la version qui le garde, s'il y en a une.
   */
  private async keepStartingDraft(row: Row): Promise<string | null> {
    const draftJson = (row.content as string) || '{"blocks":[]}';
    const draft = canonicalJson(draftJson);
    if (draft === canonicalJson('{"blocks":[]}') || draft === canonicalJson(row.published_content)) return null;
    const versions = await this.listPageVersions(row.id as string);
    const same = versions.find((version) => canonicalJson(version.content) === draft);
    if (same) return same.id;
    const ts = nowIso();
    return this.insertVersion({
      pageId: row.id as string,
      contentJson: draftJson,
      name: `initial-${ts}`,
      createdBy: null,
      createdAt: ts,
      kind: 'initial',
      editedBy: []
    });
  }

  /**
   * Journal de la page : ce que cette écriture change, bloc par bloc. Le brouillon d'avant est
   * aussi gardé comme version automatique, au plus une fois par minute, pour pouvoir y revenir.
   * `keptBefore` : version qui garde déjà ce brouillon d'avant, quand l'appelant vient de la poser.
   */
  private async recordDraftChange(
    row: Row,
    before: Page,
    after: Page,
    editorIds: string[],
    keptBefore: string | null
  ): Promise<void> {
    const items = journalItems(before.content?.blocks ?? [], after.content?.blocks ?? []);
    if (items.length === 0) return;
    const ts = after.updated_at;
    const beforeVersionId = keptBefore ?? (await this.keepAutoVersion(row, ts));
    await this.db
      .prepare(
        `INSERT INTO page_changes (id, page_id, site_id, created_at, revision, editor_ids, changes, before_version_id)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(
        uid(),
        after.id,
        after.site_id,
        ts,
        after.revision ?? 0,
        JSON.stringify(editorIds),
        JSON.stringify(items),
        beforeVersionId
      )
      .run();
    await this.db
      .prepare('DELETE FROM page_changes WHERE page_id = ? AND created_at < ?')
      .bind(after.id, new Date(Date.parse(ts) - JOURNAL_KEPT_MS).toISOString())
      .run();
  }

  /**
   * Version qui garde le brouillon lu dans `row` (celui d'avant l'écriture) : la dernière version
   * si elle a déjà ce contenu, sinon une version automatique, posée au plus une fois par minute.
   * `null` quand rien n'est gardé : brouillon vide, identique à la version en ligne, ou dans la minute.
   */
  private async keepAutoVersion(row: Row, ts: string): Promise<string | null> {
    const pageId = row.id as string;
    const draftJson = (row.content as string) || '{"blocks":[]}';
    const draft = canonicalJson(draftJson);
    if (draft === canonicalJson('{"blocks":[]}') || draft === canonicalJson(row.published_content)) return null;
    const latest = await this.db
      .prepare('SELECT id, content FROM page_versions WHERE page_id = ? ORDER BY created_at DESC, rowid DESC LIMIT 1')
      .bind(pageId)
      .first<{ id: string; content: string }>();
    if (latest && canonicalJson(latest.content) === draft) return latest.id;
    const lastAuto = await this.db
      .prepare("SELECT created_at FROM page_versions WHERE page_id = ? AND kind = 'auto' ORDER BY created_at DESC, rowid DESC LIMIT 1")
      .bind(pageId)
      .first<{ created_at: string }>();
    if (lastAuto && Date.parse(ts) - Date.parse(lastAuto.created_at) < AUTO_VERSION_INTERVAL_MS) return null;
    return this.insertVersion({
      pageId,
      contentJson: draftJson,
      name: `auto-${ts}`,
      createdBy: null,
      createdAt: ts,
      kind: 'auto',
      editedBy: parseIds(row.draft_editors)
    });
  }

  private async insertVersion(version: {
    pageId: string;
    contentJson: string;
    name: string;
    createdBy: string | null;
    createdAt: string;
    kind: PageVersionKind;
    editedBy: string[];
  }): Promise<string> {
    const id = uid();
    await this.db
      .prepare(
        `INSERT INTO page_versions (id, page_id, content, version_name, created_by, created_at, kind, edited_by)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(
        id,
        version.pageId,
        version.contentJson,
        version.name,
        version.createdBy,
        version.createdAt,
        version.kind,
        JSON.stringify(version.editedBy)
      )
      .run();
    await this.pruneVersions(version.pageId);
    if (version.kind === 'auto') await this.thinAutoVersions(version.pageId, Date.parse(version.createdAt));
    return id;
  }

  async savePageContent(id: string, content: PageContent): Promise<void> {
    await this.db
      .prepare('UPDATE pages SET content = ?, updated_at = ?, revision = revision + 1 WHERE id = ?')
      .bind(JSON.stringify(content), nowIso(), id)
      .run();
  }

  async publishPage(
    id: string,
    opts?: { createdBy?: string; versionName?: string; expectedRevision?: number }
  ): Promise<Page> {
    const row = await this.db.prepare('SELECT * FROM pages WHERE id = ?').bind(id).first<Row>();
    if (!row) throw new Error('Page not found');
    // Ce qui part en ligne est le brouillon lu ici : s'il est de la révision attendue, c'est bien lui,
    // quoi qu'on écrive ensuite.
    if (opts?.expectedRevision !== undefined && opts.expectedRevision !== Number(row.revision ?? 0)) {
      throw new RevisionConflictError(this.parsePage(row));
    }

    const ts = nowIso();
    const draftJson = (row.content as string) || '{"blocks":[]}';
    const previousLive = row.published_content as string | null;

    if (previousLive && previousLive !== draftJson) {
      await this.insertVersion({
        pageId: id,
        contentJson: previousLive,
        name: opts?.versionName ?? `publish-${ts}`,
        createdBy: opts?.createdBy ?? null,
        createdAt: ts,
        kind: 'publish',
        editedBy: parseIds(row.published_editors)
      });
    }

    // Republier sans rien changer ne retire pas leurs auteurs au contenu en ligne.
    const publishedBy =
      previousLive === draftJson
        ? parseIds(row.published_editors)
        : withId(parseIds(row.unpublished_editors), opts?.createdBy);
    await this.db
      .prepare(
        `UPDATE pages SET published_content = ?, status = 'published', updated_at = ?, published_editors = ?, unpublished_editors = '[]', publish_at = NULL, publish_by = NULL WHERE id = ?`
      )
      .bind(draftJson, ts, JSON.stringify(publishedBy), id)
      .run();
    if (row.is_homepage) await this.demoteOtherHomepages(row.site_id as string, id);

    return (await this.getPage(id))!;
  }

  async unpublishPage(id: string): Promise<void> {
    await this.db
      // Dépublier lève aussi une mise en ligne programmée : la page ne revient pas d'elle-même.
      .prepare("UPDATE pages SET status = 'draft', updated_at = ?, publish_at = NULL, publish_by = NULL WHERE id = ?")
      .bind(nowIso(), id)
      .run();
  }

  async listPageVersions(pageId: string): Promise<PageVersion[]> {
    const { results } = await this.db
      .prepare(
        "SELECT * FROM page_versions WHERE page_id = ? AND kind <> 'auto' ORDER BY created_at DESC, rowid DESC"
      )
      .bind(pageId)
      .all<Row>();
    return (results || []).map((row) => this.parseVersion(row));
  }

  private parseVersion(row: Row): PageVersion {
    return {
      id: row.id as string,
      page_id: row.page_id as string,
      content: JSON.parse((row.content as string) || '{"blocks":[]}'),
      version_name: (row.version_name as string) ?? null,
      created_by: (row.created_by as string) ?? null,
      created_at: row.created_at as string,
      kind: versionKind(row),
      edited_by: parseIds(row.edited_by)
    };
  }

  async listPageChanges(pageId: string, limit: number): Promise<PageChange[]> {
    // Le point de retour n'est rendu que si sa version existe encore : elles sont effacées avec le temps.
    const { results } = await this.db
      .prepare(
        `SELECT c.*, v.id AS kept_version_id FROM page_changes c
         LEFT JOIN page_versions v ON v.id = c.before_version_id AND v.page_id = c.page_id
         WHERE c.page_id = ? ORDER BY c.created_at DESC, c.rowid DESC LIMIT ?`
      )
      .bind(pageId, limit)
      .all<Row>();
    return (results || []).map((row) => ({
      id: row.id as string,
      page_id: row.page_id as string,
      created_at: row.created_at as string,
      revision: Number(row.revision ?? 0),
      edited_by: parseIds(row.editor_ids),
      items: JSON.parse((row.changes as string) || '[]'),
      before_version_id: (row.kept_version_id as string) ?? null
    }));
  }

  async savePageVersion(pageId: string, opts: SavePageVersionOptions): Promise<PageVersion | null> {
    const row = await this.db.prepare('SELECT * FROM pages WHERE id = ?').bind(pageId).first<Row>();
    if (!row) throw new Error('Page not found');

    const contentJson = opts.content ? JSON.stringify(opts.content) : (row.content as string) || '{"blocks":[]}';
    const versions = await this.listPageVersions(pageId);
    if (versions[0] && canonicalJson(versions[0].content) === canonicalJson(contentJson)) return null;

    const ts = nowIso();
    // Un contenu fourni à part n'a qu'un auteur ; le brouillon gardé tel quel a ceux qui l'ont écrit.
    const editedBy = opts.content
      ? withId([], opts.createdBy)
      : withId(parseIds(row.draft_editors), opts.createdBy);
    const id = await this.insertVersion({
      pageId,
      contentJson,
      name: `${opts.kind}-${ts}`,
      createdBy: opts.createdBy ?? null,
      createdAt: ts,
      kind: opts.kind,
      editedBy
    });
    if (opts.kind === 'save') {
      await this.db.prepare(`UPDATE pages SET draft_editors = '[]' WHERE id = ?`).bind(pageId).run();
    }
    return {
      id,
      page_id: pageId,
      content: JSON.parse(contentJson),
      version_name: `${opts.kind}-${ts}`,
      created_by: opts.createdBy ?? null,
      created_at: ts,
      kind: opts.kind,
      edited_by: editedBy
    };
  }

  async getPageEditorIds(pageId: string): Promise<PageEditorIds> {
    const row = await this.db.prepare('SELECT * FROM pages WHERE id = ?').bind(pageId).first<Row>();
    if (!row) throw new Error('Page not found');
    return { draft: parseIds(row.draft_editors), unpublished: parseIds(row.unpublished_editors) };
  }

  /**
   * Reprend une version dans le brouillon. Le site public ne change qu'à la
   * publication suivante. Le brouillon remplacé est gardé s'il n'existe nulle part ailleurs.
   */
  async revertPage(pageId: string, versionId?: string, opts: PageWriteOptions = {}): Promise<Page> {
    const versions = await this.listPageVersions(pageId);
    // Une version automatique n'est pas dans la liste : elle se lit par son identifiant.
    const target = versionId
      ? (versions.find((v) => v.id === versionId) ?? (await this.getAutoVersion(pageId, versionId)))
      : versions[0];
    if (!target) throw new Error('No page version to revert to');

    const row = await this.db.prepare('SELECT * FROM pages WHERE id = ?').bind(pageId).first<Row>();
    if (!row) throw new Error('Page not found');

    const ts = nowIso();
    const contentJson = JSON.stringify(target.content);
    const draftJson = (row.content as string) || '{"blocks":[]}';
    const draft = canonicalJson(draftJson);

    let keptBefore: string | null = null;
    if (draft !== canonicalJson(target.content) && draft !== canonicalJson(row.published_content)) {
      keptBefore = await this.insertVersion({
        pageId,
        contentJson: draftJson,
        name: `pre-restore-${ts}`,
        createdBy: opts.editorId ?? null,
        createdAt: ts,
        kind: 'restore',
        editedBy: parseIds(row.draft_editors)
      });
    }

    // Le brouillon repart d'une version gardée : ses auteurs sont ceux de la version, plus personne depuis.
    await this.db
      .prepare(
        `UPDATE pages SET content = ?, updated_at = ?, unpublished_editors = ?, draft_editors = '[]', revision = revision + 1 WHERE id = ?`
      )
      .bind(contentJson, ts, JSON.stringify(withId(parseIds(row.unpublished_editors), opts.editorId)), pageId)
      .run();

    const after = (await this.getPage(pageId))!;
    // Une restauration est une écriture comme les autres : le journal la montre.
    await this.recordDraftChange(row, this.parsePage(row), after, opts.editorId ? [opts.editorId] : [], keptBefore);
    return after;
  }

  private async getAutoVersion(pageId: string, versionId: string): Promise<PageVersion | undefined> {
    const row = await this.db
      .prepare("SELECT * FROM page_versions WHERE id = ? AND page_id = ? AND kind = 'auto'")
      .bind(versionId, pageId)
      .first<Row>();
    return row ? this.parseVersion(row) : undefined;
  }

  /** Les versions automatiques ont leur propre règle (`thinAutoVersions`) : elles ne chassent pas les autres. */
  private async pruneVersions(pageId: string): Promise<void> {
    await this.db
      .prepare(
        `DELETE FROM page_versions WHERE page_id = ? AND id NOT IN
           (SELECT id FROM page_versions WHERE page_id = ? AND kind <> 'auto' ORDER BY created_at DESC, rowid DESC LIMIT ?)
           AND kind <> 'auto'`
      )
      .bind(pageId, pageId, KEPT_PAGE_VERSIONS)
      .run();
  }

  private async thinAutoVersions(pageId: string, now: number): Promise<void> {
    const { results } = await this.db
      .prepare("SELECT id, created_at FROM page_versions WHERE page_id = ? AND kind = 'auto'")
      .bind(pageId)
      .all<{ id: string; created_at: string }>();
    const dropped = autoVersionsToDrop(results || [], now);
    for (let start = 0; start < dropped.length; start += 50) {
      const ids = dropped.slice(start, start + 50);
      await this.db
        .prepare(`DELETE FROM page_versions WHERE id IN (${ids.map(() => '?').join(', ')})`)
        .bind(...ids)
        .run();
    }
  }

  async deletePage(id: string): Promise<void> {
    const page = await this.getPage(id);
    // Les sous-pages remontent d'un niveau : leur adresse suit leur nouveau parent. Toutes les
    // nouvelles adresses sont contrôlées avant la moindre écriture.
    let children: string[] = [];
    if (page) {
      const tree = await this.siteTree(page.site_id);
      const grandParentSlug = page.parent_id ? (tree.find((other) => other.id === page.parent_id)?.slug ?? null) : null;
      const moved = slugsAfterRemoval(tree, id, grandParentSlug);
      for (const slug of moved.values()) {
        if (tree.some((other) => other.id !== id && !moved.has(other.id) && other.slug === slug)) throw new PageTreeError('slug_taken', slug);
      }
      children = tree.filter((other) => other.parent_id === id).map((other) => other.id);
    }
    await this.db.prepare('DELETE FROM page_versions WHERE page_id = ?').bind(id).run();
    await this.db.prepare('DELETE FROM page_changes WHERE page_id = ?').bind(id).run();
    await this.db.prepare('DELETE FROM page_comments WHERE page_id = ?').bind(id).run();
    // La page part d'abord : une sous-page peut reprendre son adresse (`a/a` devient `a`).
    await this.db.prepare('DELETE FROM pages WHERE id = ?').bind(id).run();
    for (const child of children) await this.updatePage(child, { parent_id: page?.parent_id ?? null });
  }

  async duplicatePage(id: string): Promise<Page> {
    const src = await this.getPage(id);
    if (!src) throw new Error('Page not found');
    return this.createPage({
      site_id: src.site_id,
      title: `${src.title} (copie)`,
      slug: `${src.slug}-copie-${Math.random().toString(36).slice(2, 6)}`,
      content: src.content,
      seo: src.seo,
      is_homepage: false,
      parent_id: src.parent_id ?? null,
      status: 'draft'
    });
  }

  // ============================================
  // POSTS
  // ============================================
  async getPosts(siteId: string, status?: 'draft' | 'published'): Promise<Post[]> {
    const sql = status
      ? 'SELECT * FROM posts WHERE site_id = ? AND status = ? ORDER BY updated_at DESC'
      : 'SELECT * FROM posts WHERE site_id = ? ORDER BY updated_at DESC';
    const stmt = status
      ? this.db.prepare(sql).bind(siteId, status)
      : this.db.prepare(sql).bind(siteId);
    const { results } = await stmt.all<Row>();
    return (results || []).map(this.parsePost);
  }

  async getPost(id: string): Promise<Post | null> {
    const row = await this.db.prepare('SELECT * FROM posts WHERE id = ?').bind(id).first<Row>();
    return row ? this.parsePost(row) : null;
  }

  async createPost(data: CreatePostPayload): Promise<Post> {
    const id = uid();
    const ts = nowIso();
    const body = postBody(data);
    await this.db
      .prepare(
        `INSERT INTO posts (id, site_id, title, slug, content, content_doc, excerpt, featured_image, category, tags, status, published_at, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(
        id,
        data.site_id,
        data.title,
        data.slug,
        body.content ?? '',
        body.contentDoc ?? null,
        data.excerpt ?? '',
        data.featured_image ?? '',
        data.category ?? '',
        JSON.stringify(data.tags ?? []),
        data.status ?? 'draft',
        data.published_at || (data.status === 'published' ? ts : null),
        ts,
        ts
      )
      .run();
    return (await this.getPost(id))!;
  }

  async updatePost(id: string, data: Partial<CreatePostPayload>): Promise<Post> {
    const before = await this.getPost(id);
    if (!before) throw new Error('Article introuvable.');
    const sets: string[] = [];
    const vals: unknown[] = [];
    const push = (col: string, val: unknown) => {
      sets.push(`${col} = ?`);
      vals.push(val);
    };
    if (data.title !== undefined) push('title', data.title);
    if (data.slug !== undefined) push('slug', data.slug);
    const body = postBody(data);
    if (body.content !== undefined) push('content', body.content);
    if (body.contentDoc !== undefined) push('content_doc', body.contentDoc);
    if (data.excerpt !== undefined) push('excerpt', data.excerpt);
    if (data.featured_image !== undefined) push('featured_image', data.featured_image);
    if (data.category !== undefined) push('category', data.category);
    if (data.tags !== undefined) push('tags', JSON.stringify(data.tags));
    // `null` : la date redevient celle de la mise en ligne (maintenant si l'article est publié).
    if (data.published_at === null) push('published_at', (data.status ?? before.status) === 'published' ? nowIso() : null);
    else if (data.published_at !== undefined) push('published_at', data.published_at);
    if (data.status !== undefined) {
      push('status', data.status);
      // La date de publication reste celle de la première mise en ligne, pas du dernier enregistrement.
      if (data.status === 'published' && data.published_at === undefined) {
        sets.push('published_at = COALESCE(published_at, ?)');
        vals.push(nowIso());
      }
    }
    push('updated_at', nowIso());
    sets.push('revision = revision + 1');
    vals.push(id);
    await this.db.prepare(`UPDATE posts SET ${sets.join(', ')} WHERE id = ?`).bind(...vals).run();
    const after = await this.getPost(id);
    if (!after) throw new Error('Article introuvable après mise à jour.');
    if (before.status === 'published' && before.slug !== after.slug) {
      await redirectMovedPath(this.db, after.site_id, publicPostPath(before), publicPostPath({ ...after, status: 'published' }));
    }
    return after;
  }

  async deletePost(id: string): Promise<void> {
    // Les commentaires d'un article supprimé n'ont plus d'endroit où s'afficher.
    await this.db.prepare('DELETE FROM comments WHERE post_id = ?').bind(id).run();
    await this.db.prepare('DELETE FROM post_versions WHERE post_id = ?').bind(id).run();
    await this.db.prepare('DELETE FROM posts WHERE id = ?').bind(id).run();
  }

  // ============================================
  // COLLECTIONS
  // ============================================
  async getCollections(siteId: string): Promise<Collection[]> {
    const { results } = await this.db
      .prepare('SELECT * FROM collections WHERE site_id = ? ORDER BY name')
      .bind(siteId)
      .all<Row>();
    return (results || []).map(this.parseCollection);
  }

  async getCollection(id: string): Promise<Collection | null> {
    const row = await this.db.prepare('SELECT * FROM collections WHERE id = ?').bind(id).first<Row>();
    return row ? this.parseCollection(row) : null;
  }

  async getCollectionBySlug(siteId: string, slug: string): Promise<Collection | null> {
    const row = await this.db
      .prepare('SELECT * FROM collections WHERE site_id = ? AND slug = ?')
      .bind(siteId, slug)
      .first<Row>();
    return row ? this.parseCollection(row) : null;
  }

  async createCollection(
    siteId: string,
    name: string,
    slug: string,
    fields: CollectionField[] = [],
    options?: { description?: string; in_sidebar?: boolean }
  ): Promise<Collection> {
    const id = uid();
    const ts = nowIso();
    const description = options?.description ?? '';
    if (options?.in_sidebar !== undefined) {
      await this.db
        .prepare(
          `INSERT INTO collections (id, site_id, name, slug, description, fields, in_sidebar, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .bind(id, siteId, name, slug, description, JSON.stringify(fields), options.in_sidebar ? 1 : 0, ts, ts)
        .run();
    } else {
      await this.db
        .prepare(
          `INSERT INTO collections (id, site_id, name, slug, description, fields, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .bind(id, siteId, name, slug, description, JSON.stringify(fields), ts, ts)
        .run();
    }
    return (await this.getCollection(id))!;
  }

  async updateCollection(
    id: string,
    updates: Partial<Pick<Collection, 'name' | 'slug' | 'description' | 'fields' | 'in_sidebar'>>
  ): Promise<void> {
    const sets: string[] = [];
    const vals: unknown[] = [];
    const push = (col: string, val: unknown) => {
      sets.push(`${col} = ?`);
      vals.push(val);
    };
    if (updates.name !== undefined) push('name', updates.name);
    if (updates.slug !== undefined) push('slug', updates.slug);
    if (updates.description !== undefined) push('description', updates.description);
    if (updates.fields !== undefined) push('fields', JSON.stringify(updates.fields));
    if (updates.in_sidebar !== undefined) push('in_sidebar', updates.in_sidebar ? 1 : 0);
    push('updated_at', nowIso());
    vals.push(id);
    await this.db.prepare(`UPDATE collections SET ${sets.join(', ')} WHERE id = ?`).bind(...vals).run();
  }

  async deleteCollection(id: string): Promise<void> {
    await this.db.prepare('DELETE FROM collection_items WHERE collection_id = ?').bind(id).run();
    await this.db.prepare('DELETE FROM collections WHERE id = ?').bind(id).run();
  }

  async getCollectionItems(collectionId: string): Promise<CollectionItem[]> {
    const { results } = await this.db
      .prepare('SELECT * FROM collection_items WHERE collection_id = ? ORDER BY created_at DESC')
      .bind(collectionId)
      .all<Row>();
    return (results || []).map(this.parseCollectionItem);
  }

  async createCollectionItem(
    collectionId: string,
    data: Record<string, unknown>,
    status: CollectionItem['status'] = 'draft'
  ): Promise<CollectionItem> {
    const id = uid();
    const ts = nowIso();
    await this.db
      .prepare(
        `INSERT INTO collection_items (id, collection_id, data, status, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?)`
      )
      .bind(id, collectionId, JSON.stringify(data), status, ts, ts)
      .run();
    const row = await this.db
      .prepare('SELECT * FROM collection_items WHERE id = ?')
      .bind(id)
      .first<Row>();
    return this.parseCollectionItem(row!);
  }

  async updateCollectionItem(
    id: string,
    data: Record<string, unknown>,
    status?: CollectionItem['status']
  ): Promise<void> {
    if (status !== undefined) {
      await this.db
        .prepare('UPDATE collection_items SET data = ?, status = ?, updated_at = ? WHERE id = ?')
        .bind(JSON.stringify(data), status, nowIso(), id)
        .run();
      return;
    }
    await this.db
      .prepare('UPDATE collection_items SET data = ?, updated_at = ? WHERE id = ?')
      .bind(JSON.stringify(data), nowIso(), id)
      .run();
  }

  async deleteCollectionItem(id: string): Promise<void> {
    await this.db.prepare('DELETE FROM collection_items WHERE id = ?').bind(id).run();
  }

  // ============================================
  // MENUS
  // ============================================
  async getMenus(siteId: string): Promise<Menu[]> {
    const { results } = await this.db
      .prepare('SELECT * FROM menus WHERE site_id = ? ORDER BY name')
      .bind(siteId)
      .all<Row>();
    return (results || []).map(this.parseMenu);
  }

  async getMenu(id: string): Promise<Menu | null> {
    const row = await this.db.prepare('SELECT * FROM menus WHERE id = ?').bind(id).first<Row>();
    return row ? this.parseMenu(row) : null;
  }

  async getMenuBySlug(siteId: string, slug: string): Promise<Menu | null> {
    const row = await this.db
      .prepare('SELECT * FROM menus WHERE site_id = ? AND slug = ?')
      .bind(siteId, slug)
      .first<Row>();
    return row ? this.parseMenu(row) : null;
  }

  /** Un menu neuf est un brouillon, vide en ligne jusqu'à `publishSiteSettings`, sauf `online`. */
  async createMenu(
    siteId: string,
    name: string,
    slug: string,
    items: MenuItem[] = [],
    opts: { online?: boolean } = {}
  ): Promise<Menu> {
    const id = uid();
    const ts = nowIso();
    await this.db
      .prepare(
        `INSERT INTO menus (id, site_id, name, slug, items, published_items, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(id, siteId, name, slug, JSON.stringify(items), opts.online ? null : '[]', ts, ts)
      .run();
    return (await this.getMenu(id))!;
  }

  async updateMenu(id: string, items: MenuItem[]): Promise<void> {
    await this.db
      .prepare(
        'UPDATE menus SET published_items = COALESCE(published_items, items), items = ?, updated_at = ? WHERE id = ?'
      )
      .bind(JSON.stringify(items), nowIso(), id)
      .run();
  }

  async getSiteSettingsDrafts(siteId: string): Promise<SiteSettingsDrafts> {
    const site = await this.db
      .prepare(
        'SELECT published_global_styles IS NOT NULL AND published_global_styles <> global_styles AS pending FROM sites WHERE id = ?'
      )
      .bind(siteId)
      .first<{ pending: number }>();
    const { results } = await this.db
      .prepare(
        'SELECT name FROM menus WHERE site_id = ? AND published_items IS NOT NULL AND published_items <> items ORDER BY name'
      )
      .bind(siteId)
      .all<{ name: string }>();
    return { styles: Boolean(site?.pending), menus: (results || []).map((r) => r.name) };
  }

  async publishSiteSettings(siteId: string): Promise<void> {
    const ts = nowIso();
    await this.db
      .prepare('UPDATE sites SET published_global_styles = NULL, updated_at = ? WHERE id = ?')
      .bind(ts, siteId)
      .run();
    await this.db
      .prepare('UPDATE menus SET published_items = NULL, updated_at = ? WHERE site_id = ?')
      .bind(ts, siteId)
      .run();
  }

  async deleteMenu(id: string): Promise<void> {
    await this.db.prepare('DELETE FROM menus WHERE id = ?').bind(id).run();
  }

  // ============================================
  // TEMPLATE PARTS (zones globales éditables)
  // ============================================
  async getTemplateParts(siteId: string): Promise<TemplatePart[]> {
    try {
      const { results } = await this.db
        .prepare('SELECT * FROM template_parts WHERE site_id = ? ORDER BY area')
        .bind(siteId)
        .all<Row>();
      return (results || []).map(this.parseTemplatePart);
    } catch {
      // Base non encore migrée sur 0061 : repli transparent sur les gabarits par défaut.
      return [];
    }
  }

  async getTemplatePart(siteId: string, area: TemplatePartArea): Promise<TemplatePart | null> {
    try {
      const row = await this.db
        .prepare('SELECT * FROM template_parts WHERE site_id = ? AND area = ?')
        .bind(siteId, area)
        .first<Row>();
      return row ? this.parseTemplatePart(row) : null;
    } catch {
      return null;
    }
  }

  async upsertTemplatePart(
    siteId: string,
    area: TemplatePartArea,
    content: PageContent,
    opts?: { title?: string; publish?: boolean }
  ): Promise<TemplatePart> {
    const existing = await this.getTemplatePart(siteId, area);
    const ts = nowIso();
    const contentJson = JSON.stringify(content ?? { blocks: [] });
    const title = opts?.title ?? existing?.title ?? area;
    const publish = opts?.publish === true;

    if (!existing) {
      const id = uid();
      await this.db
        .prepare(
          `INSERT INTO template_parts (id, site_id, area, title, content, published_content, status, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .bind(id, siteId, area, title, contentJson, publish ? contentJson : null, publish ? 'published' : 'draft', ts, ts)
        .run();
    } else if (publish) {
      await this.db
        .prepare(
          `UPDATE template_parts
           SET title = ?, content = ?, published_content = ?, status = 'published', updated_at = ?
           WHERE id = ?`
        )
        .bind(title, contentJson, contentJson, ts, existing.id)
        .run();
    } else {
      await this.db
        .prepare('UPDATE template_parts SET title = ?, content = ?, updated_at = ? WHERE id = ?')
        .bind(title, contentJson, ts, existing.id)
        .run();
    }

    return (await this.getTemplatePart(siteId, area))!;
  }

  async publishTemplatePart(siteId: string, area: TemplatePartArea): Promise<TemplatePart | null> {
    const existing = await this.getTemplatePart(siteId, area);
    if (!existing) return null;
    const ts = nowIso();
    await this.db
      .prepare(
        `UPDATE template_parts
         SET published_content = content, status = 'published', updated_at = ?
         WHERE id = ?`
      )
      .bind(ts, existing.id)
      .run();
    return this.getTemplatePart(siteId, area);
  }

  async deleteTemplatePart(siteId: string, area: TemplatePartArea): Promise<void> {
    await this.db.prepare('DELETE FROM template_parts WHERE site_id = ? AND area = ?').bind(siteId, area).run();
  }

  // ============================================
  // PARSERS (Row → type applicatif)
  // ============================================
  private parseSite = (row: Row): Site => ({
    id: row.id as string,
    user_id: row.user_id as string,
    name: row.name as string,
    slug: row.slug as string,
    custom_domain: (row.custom_domain as string) ?? undefined,
    favicon_url: (row.favicon_url as string) ?? undefined,
    global_styles: JSON.parse((row.global_styles as string) || '{}'),
    published_global_styles: row.published_global_styles
      ? JSON.parse(row.published_global_styles as string)
      : null,
    seo_defaults: JSON.parse((row.seo_defaults as string) || '{}'),
    settings: this.parseSiteSettings(row.settings),
    extensions: this.parseSiteExtensions(row.extensions),
    linked_screens: this.parseSiteLinkedScreens(row.linked_screens),
    sidebar_hidden_extensions: this.parseSiteHiddenExtensions(row.sidebar_hidden_extensions),
    is_published: !!row.is_published,
    published_at: (row.published_at as string) ?? undefined,
    created_at: row.created_at as string,
    updated_at: row.updated_at as string
  });

  private parseSiteSettings(value: unknown): SiteSettings {
    if (typeof value !== 'string') {
      throw new Error('Colonne sites.settings absente : appliquer la migration 0017_site_settings.');
    }
    return JSON.parse(value) as SiteSettings;
  }

  private parseSiteExtensions(value: unknown): ExtensionId[] {
    if (typeof value !== 'string') {
      throw new Error('Colonne sites.extensions absente : appliquer la migration 0013_site_extensions.');
    }
    return parseExtensions(JSON.parse(value));
  }

  private parseSiteHiddenExtensions(value: unknown): ExtensionId[] {
    if (typeof value !== 'string') {
      throw new Error('Colonne sites.sidebar_hidden_extensions absente : appliquer la migration 0045_extension_sidebar.');
    }
    return parseExtensions(JSON.parse(value));
  }

  private parseSiteLinkedScreens(value: unknown): LinkedScreen[] {
    if (typeof value !== 'string') {
      throw new Error('Colonne sites.linked_screens absente : appliquer la migration 0044_linked_screens.');
    }
    return parseLinkedScreens(JSON.parse(value));
  }

  private parsePageSummary = (row: Row): PageSummary => ({
    id: row.id as string,
    site_id: row.site_id as string,
    title: row.title as string,
    slug: row.slug as string,
    seo: JSON.parse((row.seo as string) || '{}'),
    is_homepage: !!row.is_homepage,
    parent_id: typeof row.parent_id === 'string' ? row.parent_id : null,
    status: row.status as Page['status'],
    revision: Number(row.revision ?? 0),
    publish_at: typeof row.publish_at === 'string' ? row.publish_at : null,
    created_at: row.created_at as string,
    updated_at: row.updated_at as string
  });

  private parsePage = (row: Row): Page => {
    const publishedRaw = row.published_content as string | null | undefined;
    return {
      id: row.id as string,
      site_id: row.site_id as string,
      title: row.title as string,
      slug: row.slug as string,
      content: JSON.parse((row.content as string) || '{"blocks":[]}'),
      published_content: publishedRaw
        ? JSON.parse(publishedRaw)
        : null,
      seo: JSON.parse((row.seo as string) || '{}'),
      is_homepage: !!row.is_homepage,
      parent_id: typeof row.parent_id === 'string' ? row.parent_id : null,
      status: row.status as Page['status'],
      revision: Number(row.revision ?? 0),
      publish_at: typeof row.publish_at === 'string' ? row.publish_at : null,
      created_at: row.created_at as string,
      updated_at: row.updated_at as string
    };
  };

  private parsePost = (row: Row): Post => ({
    id: row.id as string,
    site_id: row.site_id as string,
    title: row.title as string,
    slug: row.slug as string,
    content: (row.content as string) ?? '',
    content_doc: parseStoredRichDoc(row.content_doc),
    excerpt: (row.excerpt as string) ?? '',
    featured_image: (row.featured_image as string) ?? '',
    category: (row.category as string) ?? '',
    tags: JSON.parse((row.tags as string) || '[]'),
    author_id: (row.author_id as string) ?? undefined,
    status: row.status as Post['status'],
    published_at: (row.published_at as string) ?? undefined,
    draft: parseDraft(row.draft),
    revision: Number(row.revision ?? 0),
    created_at: row.created_at as string,
    updated_at: row.updated_at as string
  });

  private parseCollection = (row: Row): Collection => ({
    id: row.id as string,
    site_id: row.site_id as string,
    name: row.name as string,
    slug: row.slug as string,
    description: (row.description as string) ?? '',
    fields: JSON.parse((row.fields as string) || '[]'),
    in_sidebar: Boolean(row.in_sidebar),
    created_at: row.created_at as string,
    updated_at: row.updated_at as string
  });

  private parseCollectionItem = (row: Row): CollectionItem => ({
    id: row.id as string,
    collection_id: row.collection_id as string,
    data: JSON.parse((row.data as string) || '{}'),
    status: row.status as CollectionItem['status'],
    created_at: row.created_at as string,
    updated_at: row.updated_at as string
  });

  private parseMenu = (row: Row): Menu => ({
    id: row.id as string,
    site_id: row.site_id as string,
    name: row.name as string,
    slug: row.slug as string,
    items: JSON.parse((row.items as string) || '[]'),
    published_items: row.published_items ? JSON.parse(row.published_items as string) : null,
    created_at: row.created_at as string,
    updated_at: row.updated_at as string
  });

  private parseTemplatePart = (row: Row): TemplatePart => {
    const publishedRaw = row.published_content as string | null | undefined;
    return {
      id: row.id as string,
      site_id: row.site_id as string,
      area: row.area as TemplatePartArea,
      title: (row.title as string) || (row.area as string),
      content: JSON.parse((row.content as string) || '{"blocks":[]}'),
      published_content: publishedRaw ? JSON.parse(publishedRaw) : null,
      status: (row.status as TemplatePart['status']) || 'draft',
      created_at: row.created_at as string,
      updated_at: row.updated_at as string
    };
  };
}

/** Crée un adapter DB sur un binding D1. */
export function createD1DatabaseAdapter(d1Binding: D1Like): D1DatabaseAdapter {
  return new D1DatabaseAdapter(d1Binding);
}
