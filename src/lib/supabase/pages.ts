/**
 * LIGHTFRAME - Pages API
 * CRUD operations for pages
 */

import { supabase, isSupabaseConfigured } from './client';
import type { Page, CreatePagePayload, UpdatePagePayload } from '#lib/types/index.js';
import { KEPT_PAGE_VERSIONS } from '#lib/db/types.js';

/** Get all pages for a site */
export async function getSitePages(siteId: string): Promise<Page[]> {
  if (!isSupabaseConfigured) return [];
  
  const { data, error } = await supabase
    .from('pages')
    .select('*')
    .eq('site_id', siteId)
    .order('updated_at', { ascending: false });
  
  if (error) throw error;
  return (data || []) as Page[];
}

/** Get a single page */
export async function getPage(pageId: string): Promise<Page | null> {
  if (!isSupabaseConfigured) return null;
  
  const { data, error } = await supabase
    .from('pages')
    .select('*')
    .eq('id', pageId)
    .single();
  
  if (error) return null;
  return data as Page;
}

/** Get homepage for a site */
export async function getHomepage(siteId: string): Promise<Page | null> {
  if (!isSupabaseConfigured) return null;
  
  const { data, error } = await supabase
    .from('pages')
    .select('*')
    .eq('site_id', siteId)
    .eq('is_homepage', true)
    .single();
  
  if (error) return null;
  return data as Page;
}

/** Get page by slug */
export async function getPageBySlug(siteId: string, slug: string): Promise<Page | null> {
  if (!isSupabaseConfigured) return null;
  
  const { data, error } = await supabase
    .from('pages')
    .select('*')
    .eq('site_id', siteId)
    .eq('slug', slug)
    .single();
  
  if (error) return null;
  return data as Page;
}

/** Create a new page */
export async function createPage(payload: CreatePagePayload): Promise<Page> {
  if (!isSupabaseConfigured) throw new Error('Supabase not configured');
  
  const { data, error } = await supabase
    .from('pages')
    .insert({
      site_id: payload.site_id,
      title: payload.title,
      slug: payload.slug,
      content: payload.content || { blocks: [] },
      seo: payload.seo || {},
      is_homepage: payload.is_homepage || false,
      status: payload.status || 'draft'
    })
    .select()
    .single();
  
  if (error) throw error;
  return data as Page;
}

/** Update a page (draft fields). status=published → publishPage (versioning). */
export async function updatePage(pageId: string, payload: UpdatePagePayload): Promise<Page> {
  if (!isSupabaseConfigured) throw new Error('Supabase not configured');

  if (payload.status === 'published') {
    const { status: _s, ...rest } = payload;
    if (Object.keys(rest).length > 0) {
      await updatePage(pageId, rest);
    }
    return publishPage(pageId);
  }

  const { data, error } = await supabase
    .from('pages')
    .update({ ...payload, updated_at: new Date().toISOString() })
    .eq('id', pageId)
    .select()
    .single();

  if (error) throw error;
  return data as Page;
}

/** Save page content (for auto-save) */
export async function savePageContent(pageId: string, content: Page['content']): Promise<void> {
  if (!isSupabaseConfigured) return;
  
  const { error } = await supabase
    .from('pages')
    .update({ content, updated_at: new Date().toISOString() })
    .eq('id', pageId);
  
  if (error) throw error;
}

/** Publish a page (snapshot previous live → page_versions, copy content → published_content) */
export async function publishPage(
  pageId: string,
  opts?: { createdBy?: string; versionName?: string }
): Promise<Page> {
  if (!isSupabaseConfigured) throw new Error('Supabase not configured');

  const current = await getPage(pageId);
  if (!current) throw new Error('Page not found');

  const ts = new Date().toISOString();
  const previousLive = current.published_content;
  if (previousLive && JSON.stringify(previousLive) !== JSON.stringify(current.content)) {
    const { error: verErr } = await supabase.from('page_versions').insert({
      page_id: pageId,
      content: previousLive,
      version_name: opts?.versionName ?? `publish-${ts}`,
      created_by: opts?.createdBy ?? null
    });
    if (verErr) throw verErr;
    await pruneVersions(pageId);
  }

  const { data, error } = await supabase
    .from('pages')
    .update({
      published_content: current.content,
      status: 'published',
      updated_at: ts
    })
    .eq('id', pageId)
    .select()
    .single();

  if (error) throw error;
  return data as Page;
}

/** Unpublish a page */
export async function unpublishPage(pageId: string): Promise<void> {
  if (!isSupabaseConfigured) return;
  
  const { error } = await supabase
    .from('pages')
    .update({ status: 'draft', updated_at: new Date().toISOString() })
    .eq('id', pageId);
  
  if (error) throw error;
}

/** List page versions (newest first) */
export async function listPageVersions(pageId: string) {
  if (!isSupabaseConfigured) return [];
  const { data, error } = await supabase
    .from('page_versions')
    .select('*')
    .eq('page_id', pageId)
    .order('created_at', { ascending: false });
  if (error) throw error;
  return (data || []) as import('#lib/types/page.js').PageVersion[];
}

/** Reprend une version (la plus récente par défaut) dans le brouillon, sans publier */
export async function revertPage(pageId: string, versionId?: string): Promise<Page> {
  if (!isSupabaseConfigured) throw new Error('Supabase not configured');
  const versions = await listPageVersions(pageId);
  const target = versionId ? versions.find((v) => v.id === versionId) : versions[0];
  if (!target) throw new Error('No page version to revert to');

  const current = await getPage(pageId);
  if (!current) throw new Error('Page not found');
  const ts = new Date().toISOString();
  const draft = JSON.stringify(current.content);
  if (draft !== JSON.stringify(target.content) && draft !== JSON.stringify(current.published_content)) {
    const { error: verErr } = await supabase.from('page_versions').insert({
      page_id: pageId,
      content: current.content,
      version_name: `pre-restore-${ts}`
    });
    if (verErr) throw verErr;
    await pruneVersions(pageId);
  }

  const { data, error } = await supabase
    .from('pages')
    .update({
      content: target.content,
      updated_at: ts
    })
    .eq('id', pageId)
    .select()
    .single();
  if (error) throw error;
  return data as Page;
}

async function pruneVersions(pageId: string): Promise<void> {
  const { data, error } = await supabase
    .from('page_versions')
    .select('id')
    .eq('page_id', pageId)
    .order('created_at', { ascending: false })
    .range(KEPT_PAGE_VERSIONS, KEPT_PAGE_VERSIONS + 999);
  if (error) throw error;
  if (!data?.length) return;
  const { error: deleteError } = await supabase
    .from('page_versions')
    .delete()
    .in('id', data.map((row) => row.id));
  if (deleteError) throw deleteError;
}

/** Delete a page */
export async function deletePage(pageId: string): Promise<void> {
  if (!isSupabaseConfigured) return;
  
  const { error } = await supabase
    .from('pages')
    .delete()
    .eq('id', pageId);
  
  if (error) throw error;
}

/** Duplicate a page */
export async function duplicatePage(pageId: string): Promise<Page> {
  const original = await getPage(pageId);
  if (!original) throw new Error('Page not found');
  
  return createPage({
    site_id: original.site_id,
    title: `${original.title} (Copy)`,
    slug: `${original.slug}-copy`,
    content: original.content,
    seo: original.seo,
    is_homepage: false,
    status: 'draft'
  });
}
