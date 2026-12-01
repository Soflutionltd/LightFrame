/**
 * LIGHTFRAME - Collections API
 * CRUD for dynamic content types and their items
 */

import { supabase, isSupabaseConfigured } from './client';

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

export async function getSiteCollections(siteId: string): Promise<Collection[]> {
  if (!isSupabaseConfigured) return [];
  const { data, error } = await supabase
    .from('collections').select('*').eq('site_id', siteId).order('name');
  if (error) throw error;
  return (data || []) as Collection[];
}

export async function getCollection(id: string): Promise<Collection | null> {
  if (!isSupabaseConfigured) return null;
  const { data, error } = await supabase
    .from('collections').select('*').eq('id', id).single();
  if (error) return null;
  return data as Collection;
}

export async function createCollection(siteId: string, name: string, slug: string, fields: CollectionField[] = []): Promise<Collection> {
  if (!isSupabaseConfigured) throw new Error('Supabase not configured');
  const { data, error } = await supabase
    .from('collections').insert({ site_id: siteId, name, slug, fields }).select().single();
  if (error) throw error;
  return data as Collection;
}

export async function updateCollection(id: string, updates: Partial<Pick<Collection, 'name' | 'slug' | 'description' | 'fields'>>): Promise<void> {
  if (!isSupabaseConfigured) return;
  const { error } = await supabase.from('collections').update(updates).eq('id', id);
  if (error) throw error;
}

export async function deleteCollection(id: string): Promise<void> {
  if (!isSupabaseConfigured) return;
  const { error } = await supabase.from('collections').delete().eq('id', id);
  if (error) throw error;
}

export async function getCollectionItems(collectionId: string): Promise<CollectionItem[]> {
  if (!isSupabaseConfigured) return [];
  const { data, error } = await supabase
    .from('collection_items').select('*').eq('collection_id', collectionId).order('created_at', { ascending: false });
  if (error) throw error;
  return (data || []) as CollectionItem[];
}

export async function createCollectionItem(collectionId: string, itemData: Record<string, unknown>): Promise<CollectionItem> {
  if (!isSupabaseConfigured) throw new Error('Supabase not configured');
  const { data, error } = await supabase
    .from('collection_items').insert({ collection_id: collectionId, data: itemData }).select().single();
  if (error) throw error;
  return data as CollectionItem;
}

export async function updateCollectionItem(id: string, itemData: Record<string, unknown>): Promise<void> {
  if (!isSupabaseConfigured) return;
  const { error } = await supabase
    .from('collection_items').update({ data: itemData, updated_at: new Date().toISOString() }).eq('id', id);
  if (error) throw error;
}

export async function deleteCollectionItem(id: string): Promise<void> {
  if (!isSupabaseConfigured) return;
  const { error } = await supabase.from('collection_items').delete().eq('id', id);
  if (error) throw error;
}
