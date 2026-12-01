/**
 * LIGHTFRAME - Artworks (Œuvres) API
 * CRUD for the gallery's core content type: artworks attributed to artists.
 */

import { supabase, isSupabaseConfigured } from './client';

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
  /** URL de la fiche publique. Généré côté D1 ; absent du schéma Supabase historique. */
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

/** Get all artworks for a site */
export async function getSiteArtworks(siteId: string): Promise<Artwork[]> {
  if (!isSupabaseConfigured) return [];

  const { data, error } = await supabase
    .from('artworks')
    .select('*')
    .eq('site_id', siteId)
    .order('sort_order', { ascending: true, nullsFirst: false })
    .order('updated_at', { ascending: false });

  if (error) throw error;
  return (data || []) as Artwork[];
}

/** Persist a new manual order. `items` maps artwork id -> sort_order index. */
export async function reorderArtworks(items: { id: string; sort_order: number }[]): Promise<void> {
  if (!isSupabaseConfigured) return;
  await Promise.all(
    items.map((i) =>
      supabase.from('artworks').update({ sort_order: i.sort_order }).eq('id', i.id)
    )
  );
}

/** Get a single artwork */
export async function getArtwork(artworkId: string): Promise<Artwork | null> {
  if (!isSupabaseConfigured) return null;

  const { data, error } = await supabase
    .from('artworks')
    .select('*')
    .eq('id', artworkId)
    .single();

  if (error) return null;
  return data as Artwork;
}

/** Create an artwork */
export async function createArtwork(payload: CreateArtworkPayload): Promise<Artwork> {
  if (!isSupabaseConfigured) throw new Error('Supabase not configured');

  const { data, error } = await supabase
    .from('artworks')
    .insert({
      site_id: payload.site_id,
      title: payload.title,
      artist: payload.artist || '',
      year: payload.year || '',
      medium: payload.medium || '',
      dimensions: payload.dimensions || '',
      price: payload.price ?? null,
      currency: payload.currency || 'EUR',
      description: payload.description || '',
      featured_image: payload.featured_image || '',
      status: payload.status || 'draft'
    })
    .select()
    .single();

  if (error) throw error;
  return data as Artwork;
}

/** Update an artwork */
export async function updateArtwork(
  artworkId: string,
  payload: Partial<CreateArtworkPayload>
): Promise<Artwork> {
  if (!isSupabaseConfigured) throw new Error('Supabase not configured');

  const updates: Record<string, unknown> = { ...payload, updated_at: new Date().toISOString() };
  if (payload.status === 'published') {
    updates.published_at = new Date().toISOString();
  }

  const { data, error } = await supabase
    .from('artworks')
    .update(updates)
    .eq('id', artworkId)
    .select()
    .single();

  if (error) throw error;
  return data as Artwork;
}

/** Delete an artwork */
export async function deleteArtwork(artworkId: string): Promise<void> {
  if (!isSupabaseConfigured) return;

  const { error } = await supabase.from('artworks').delete().eq('id', artworkId);
  if (error) throw error;
}
