/**
 * LIGHTFRAME - Sites API
 * CRUD operations for sites
 */

import { supabase, isSupabaseConfigured } from './client';
import type { Site, CreateSitePayload, UpdateSitePayload } from '#lib/types/index.js';

/** Get all sites for the current user */
export async function getUserSites(): Promise<Site[]> {
  if (!isSupabaseConfigured) return [];
  
  const { data, error } = await supabase
    .from('sites')
    .select('*')
    .order('updated_at', { ascending: false });
  
  if (error) throw error;
  return (data || []) as Site[];
}

/** Get a single site by ID */
export async function getSite(siteId: string): Promise<Site | null> {
  if (!isSupabaseConfigured) return null;
  
  const { data, error } = await supabase
    .from('sites')
    .select('*')
    .eq('id', siteId)
    .single();
  
  if (error) return null;
  return data as Site;
}

/** Create a new site */
export async function createSite(payload: CreateSitePayload & { user_id: string }): Promise<Site> {
  if (!isSupabaseConfigured) throw new Error('Supabase not configured');
  
  const { data, error } = await supabase
    .from('sites')
    .insert({
      user_id: payload.user_id,
      name: payload.name,
      slug: payload.slug,
      global_styles: payload.global_styles || {},
      seo_defaults: payload.seo_defaults || {}
    })
    .select()
    .single();
  
  if (error) throw error;
  return data as Site;
}

/** Update a site */
export async function updateSite(siteId: string, payload: UpdateSitePayload): Promise<Site> {
  if (!isSupabaseConfigured) throw new Error('Supabase not configured');
  
  const { data, error } = await supabase
    .from('sites')
    .update(payload)
    .eq('id', siteId)
    .select()
    .single();
  
  if (error) throw error;
  return data as Site;
}

/** Delete a site */
export async function deleteSite(siteId: string): Promise<void> {
  if (!isSupabaseConfigured) throw new Error('Supabase not configured');
  
  const { error } = await supabase
    .from('sites')
    .delete()
    .eq('id', siteId);
  
  if (error) throw error;
}

/** Check if a slug is available */
export async function isSlugAvailable(slug: string): Promise<boolean> {
  if (!isSupabaseConfigured) return true;
  
  const { data } = await supabase
    .from('sites')
    .select('id')
    .eq('slug', slug)
    .maybeSingle();
  
  return !data;
}
