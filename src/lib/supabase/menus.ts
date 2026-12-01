/**
 * LIGHTFRAME - Menus API
 * CRUD for navigation menus
 */

import { supabase, isSupabaseConfigured } from './client';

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

export async function getSiteMenus(siteId: string): Promise<Menu[]> {
  if (!isSupabaseConfigured) return [];
  const { data, error } = await supabase
    .from('menus').select('*').eq('site_id', siteId).order('name');
  if (error) throw error;
  return (data || []) as Menu[];
}

export async function getMenu(id: string): Promise<Menu | null> {
  if (!isSupabaseConfigured) return null;
  const { data, error } = await supabase
    .from('menus').select('*').eq('id', id).single();
  if (error) return null;
  return data as Menu;
}

export async function getMenuBySlug(siteId: string, slug: string): Promise<Menu | null> {
  if (!isSupabaseConfigured) return null;
  const { data, error } = await supabase
    .from('menus').select('*').eq('site_id', siteId).eq('slug', slug).single();
  if (error) return null;
  return data as Menu;
}

export async function createMenu(siteId: string, name: string, slug: string, items: MenuItem[] = []): Promise<Menu> {
  if (!isSupabaseConfigured) throw new Error('Supabase not configured');
  const { data, error } = await supabase
    .from('menus').insert({ site_id: siteId, name, slug, items }).select().single();
  if (error) throw error;
  return data as Menu;
}

export async function updateMenu(id: string, items: MenuItem[]): Promise<void> {
  if (!isSupabaseConfigured) return;
  const { error } = await supabase
    .from('menus').update({ items, updated_at: new Date().toISOString() }).eq('id', id);
  if (error) throw error;
}

export async function deleteMenu(id: string): Promise<void> {
  if (!isSupabaseConfigured) return;
  const { error } = await supabase.from('menus').delete().eq('id', id);
  if (error) throw error;
}
