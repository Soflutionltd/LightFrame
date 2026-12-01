/**
 * LIGHTFRAME - Supabase Database Adapter
 * Wraps the existing Supabase client into the DatabaseAdapter interface
 */

import type { DatabaseAdapter, AuthAdapter, StorageAdapter, MediaItemRecord, LightframeAdapter, PublicArtwork, PublicArtworkDetail, PageWriteOptions, PageEditorIds } from './types';
import type { Site, CreateSitePayload, UpdateSitePayload } from '#lib/types/site.js';
import type { Page, CreatePagePayload, UpdatePagePayload, PageChange, PageContent, PageVersion } from '#lib/types/page.js';
import type { Profile } from '#lib/types/user.js';

import { supabase, isSupabaseConfigured } from '#lib/supabase/client.js';

import * as sitesApi from '#lib/supabase/sites.js';
import * as pagesApi from '#lib/supabase/pages.js';
import * as postsApi from '#lib/supabase/posts.js';
import * as collectionsApi from '#lib/supabase/collections.js';
import * as menusApi from '#lib/supabase/menus.js';
import * as mediaApi from '#lib/supabase/media.js';
import * as artworksApi from '#lib/supabase/artworks.js';
import * as authApi from '#lib/supabase/auth.js';

// ============================================
// DATABASE ADAPTER
// ============================================

const REVISIONS_NEED_D1 = 'Le contrôle de révision et les versions enregistrées demandent le stockage D1.';

class SupabaseDatabaseAdapter implements DatabaseAdapter {
  readonly name = 'supabase';

  // Sites
  async getSites(userId: string) { return sitesApi.getUserSites(); }
  async getSite(id: string) { return sitesApi.getSite(id); }
  async getSiteBySlug(slug: string, publishedOnly = false) {
    if (!isSupabaseConfigured) return null;
    let query = supabase.from('sites').select('*').eq('slug', slug);
    if (publishedOnly) query = query.eq('is_published', true);
    const { data } = await query.single();
    return data as Site | null;
  }
  async getPrimarySite() {
    if (!isSupabaseConfigured) return null;
    const { data } = await supabase
      .from('sites')
      .select('*')
      .order('created_at', { ascending: true })
      .limit(1)
      .maybeSingle();
    return (data as Site | null) ?? null;
  }
  async createSite(data: CreateSitePayload & { user_id: string }) { return sitesApi.createSite(data); }
  async updateSite(id: string, data: UpdateSitePayload) { return sitesApi.updateSite(id, data); }
  async deleteSite(id: string) { return sitesApi.deleteSite(id); }
  async isSlugAvailable(slug: string) { return sitesApi.isSlugAvailable(slug); }

  // Pages
  async getPages(siteId: string) { return pagesApi.getSitePages(siteId); }
  async getPage(id: string) { return pagesApi.getPage(id); }
  async getHomepage(siteId: string) { return pagesApi.getHomepage(siteId); }
  async getPageBySlug(siteId: string, slug: string) { return pagesApi.getPageBySlug(siteId, slug); }
  async getPublishedArtworks(siteId: string): Promise<PublicArtwork[]> {
    const { data } = await supabase
      .from('artworks')
      .select('title, artist, year, medium, featured_image, status, sort_order')
      .eq('site_id', siteId)
      .in('status', ['published', 'sold'])
      .order('sort_order', { ascending: true, nullsFirst: false });
    return (data ?? []).map((a) => {
      const row = a as {
        title: string;
        artist?: string;
        year?: string;
        medium?: string;
        featured_image?: string;
        status?: string;
      };
      return {
        title: row.title,
        artist: row.artist ?? '',
        year: row.year ?? '',
        medium: row.medium ?? '',
        image: row.featured_image ?? '',
        status: row.status ?? 'published'
      };
    });
  }
  /**
   * Fiches d'œuvre : non disponibles sur le chemin Supabase historique, dont la
   * table `artworks` n'a pas de colonne `slug` (ajoutée par la migration D1
   * 0005). Les instances concernées (mode démo / SaaS legacy) renvoient donc
   * une 404 sur /oeuvres/<slug> au lieu d'interroger une colonne inexistante.
   */
  async getPublishedArtworkBySlug(
    _siteId: string,
    _slug: string
  ): Promise<PublicArtworkDetail | null> {
    return null;
  }
  async getArtworks(siteId: string) {
    return artworksApi.getSiteArtworks(siteId);
  }
  async getArtwork(id: string) {
    return artworksApi.getArtwork(id);
  }
  async createArtwork(data: artworksApi.CreateArtworkPayload) {
    return artworksApi.createArtwork(data);
  }
  async updateArtwork(id: string, data: Partial<artworksApi.CreateArtworkPayload>) {
    return artworksApi.updateArtwork(id, data);
  }
  async deleteArtwork(id: string) {
    return artworksApi.deleteArtwork(id);
  }
  async reorderArtworks(items: Array<{ id: string; sort_order: number }>) {
    return artworksApi.reorderArtworks(items);
  }
  async createPage(data: CreatePagePayload) { return pagesApi.createPage(data); }
  async updatePage(id: string, data: UpdatePagePayload, opts: PageWriteOptions = {}) {
    if (opts.expectedRevision !== undefined) throw new Error(REVISIONS_NEED_D1);
    return pagesApi.updatePage(id, data);
  }
  async savePageContent(id: string, content: PageContent) { return pagesApi.savePageContent(id, content); }
  async publishPage(id: string, opts?: { createdBy?: string; versionName?: string; expectedRevision?: number }) {
    if (opts?.expectedRevision !== undefined) throw new Error(REVISIONS_NEED_D1);
    return pagesApi.publishPage(id, opts);
  }
  async unpublishPage(id: string) { return pagesApi.unpublishPage(id); }
  async listPageVersions(pageId: string): Promise<PageVersion[]> {
    const rows = await pagesApi.listPageVersions(pageId);
    return rows.map((row) => ({
      ...row,
      kind: String(row.version_name ?? '').startsWith('pre-re') ? 'restore' : 'publish',
      edited_by: row.created_by ? [row.created_by] : []
    }));
  }
  async listPageChanges(): Promise<PageChange[]> { return []; }
  async savePageVersion(): Promise<PageVersion | null> {
    throw new Error(REVISIONS_NEED_D1);
  }
  // Supabase ne suit pas les auteurs du brouillon : personne à nommer.
  async getPageEditorIds(_pageId: string): Promise<PageEditorIds> { return { draft: [], unpublished: [] }; }
  async revertPage(pageId: string, versionId?: string) { return pagesApi.revertPage(pageId, versionId); }
  async deletePage(id: string) { return pagesApi.deletePage(id); }
  async duplicatePage(id: string) { return pagesApi.duplicatePage(id); }

  // Posts
  async getPosts(siteId: string, status?: 'draft' | 'published') { return postsApi.getSitePosts(siteId, status); }
  async getPost(id: string) { return postsApi.getPost(id); }
  async createPost(data: postsApi.CreatePostPayload) { return postsApi.createPost(data); }
  async updatePost(id: string, data: Partial<postsApi.CreatePostPayload>) { return postsApi.updatePost(id, data); }
  async deletePost(id: string) { return postsApi.deletePost(id); }

  // Collections
  async getCollections(siteId: string) { return collectionsApi.getSiteCollections(siteId); }
  async getCollection(id: string) { return collectionsApi.getCollection(id); }
  async createCollection(siteId: string, name: string, slug: string, fields?: collectionsApi.CollectionField[]) { return collectionsApi.createCollection(siteId, name, slug, fields); }
  async updateCollection(id: string, updates: Partial<Pick<collectionsApi.Collection, 'name' | 'slug' | 'description' | 'fields'>>) { return collectionsApi.updateCollection(id, updates); }
  async deleteCollection(id: string) { return collectionsApi.deleteCollection(id); }
  async getCollectionItems(collectionId: string) { return collectionsApi.getCollectionItems(collectionId); }
  async createCollectionItem(collectionId: string, data: Record<string, unknown>) { return collectionsApi.createCollectionItem(collectionId, data); }
  async updateCollectionItem(id: string, data: Record<string, unknown>) { return collectionsApi.updateCollectionItem(id, data); }
  async deleteCollectionItem(id: string) { return collectionsApi.deleteCollectionItem(id); }

  // Menus
  async getMenus(siteId: string) { return menusApi.getSiteMenus(siteId); }
  async getMenu(id: string) { return menusApi.getMenu(id); }
  async getMenuBySlug(siteId: string, slug: string) { return menusApi.getMenuBySlug(siteId, slug); }
  async createMenu(siteId: string, name: string, slug: string, items?: menusApi.MenuItem[]) { return menusApi.createMenu(siteId, name, slug, items); }
  async updateMenu(id: string, items: menusApi.MenuItem[]) { return menusApi.updateMenu(id, items); }
  async deleteMenu(id: string) { return menusApi.deleteMenu(id); }

  // Pas de brouillon côté Supabase : styles et menus sont en ligne dès l'enregistrement.
  async getSiteSettingsDrafts(_siteId: string) { return { styles: false, menus: [] as string[] }; }
  async publishSiteSettings(_siteId: string) {}
}

// ============================================
// AUTH ADAPTER
// ============================================

class SupabaseAuthAdapter implements AuthAdapter {
  readonly name = 'supabase';

  async signUp(email: string, password: string, fullName?: string) { return authApi.signUp(email, password, fullName); }
  async signIn(email: string, password: string) { return authApi.signIn(email, password); }
  async signOut() { return authApi.signOut(); }
  async getSession() { return authApi.getSession(); }
  async getUser() { return authApi.getUser(); }
  async getProfile(userId: string) { return authApi.getProfile(userId); }
  onAuthStateChange(callback: (event: string, session: any) => void) { return authApi.onAuthStateChange(callback); }
  async resetPassword(email: string) { return authApi.resetPassword(email); }
}

// ============================================
// STORAGE ADAPTER
// ============================================

class SupabaseStorageAdapter implements StorageAdapter {
  readonly name = 'supabase';

  async upload(siteId: string, file: File) { return mediaApi.uploadFile(siteId, file) as Promise<MediaItemRecord>; }
  async list(siteId: string) { return mediaApi.getSiteMedia(siteId) as Promise<MediaItemRecord[]>; }
  async delete(id: string, filename: string) { return mediaApi.deleteMedia(id, filename); }
  async updateAlt(id: string, altText: string) { return mediaApi.updateMediaAlt(id, altText); }
  async replace(id: string, file: File) {
    return mediaApi.replaceMedia(id, file) as Promise<MediaItemRecord>;
  }
  async setVariants(): Promise<MediaItemRecord | null> {
    throw new Error('Les tailles réduites demandent le stockage R2');
  }
  getPublicUrl(filename: string) {
    if (!isSupabaseConfigured) return '';
    return supabase.storage.from('media').getPublicUrl(filename).data.publicUrl;
  }
}

// ============================================
// FACTORY
// ============================================

export function createSupabaseAdapter(): LightframeAdapter {
  return {
    db: new SupabaseDatabaseAdapter(),
    auth: new SupabaseAuthAdapter(),
    storage: new SupabaseStorageAdapter(),
    isConfigured: isSupabaseConfigured
  };
}
