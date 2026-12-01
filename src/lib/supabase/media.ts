/**
 * LIGHTFRAME - Media API
 * Upload and manage media files via Supabase Storage
 */

import { supabase, isSupabaseConfigured } from './client';
import type { MediaItem } from '#lib/types/index.js';

const BUCKET = 'media';

/** Upload a file to Supabase Storage */
export async function uploadFile(siteId: string, file: File): Promise<MediaItem> {
  if (!isSupabaseConfigured) throw new Error('Supabase not configured');
  
  const ext = file.name.split('.').pop()?.toLowerCase() || 'bin';
  const filename = `${siteId}/${crypto.randomUUID()}.${ext}`;
  
  const { error: uploadError } = await supabase.storage
    .from(BUCKET)
    .upload(filename, file, {
      cacheControl: '3600',
      upsert: false
    });
  
  if (uploadError) throw uploadError;
  
  const { data: { publicUrl } } = supabase.storage
    .from(BUCKET)
    .getPublicUrl(filename);
  
  // Save metadata to DB
  const { data, error } = await supabase
    .from('media')
    .insert({
      site_id: siteId,
      filename,
      original_name: file.name,
      url: publicUrl,
      type: file.type,
      size: file.size,
      alt_text: ''
    })
    .select()
    .single();
  
  if (error) throw error;
  return data as MediaItem;
}

/** Get all media for a site */
export async function getSiteMedia(siteId: string): Promise<MediaItem[]> {
  if (!isSupabaseConfigured) return [];
  
  const { data, error } = await supabase
    .from('media')
    .select('*')
    .eq('site_id', siteId)
    .order('created_at', { ascending: false });
  
  if (error) throw error;
  return (data || []) as MediaItem[];
}

/** Delete a media item */
export async function deleteMedia(mediaId: string, filename: string): Promise<void> {
  if (!isSupabaseConfigured) return;
  
  // Delete from storage
  await supabase.storage.from(BUCKET).remove([filename]);
  
  // Delete from DB
  const { error } = await supabase
    .from('media')
    .delete()
    .eq('id', mediaId);
  
  if (error) throw error;
}

/** Update media alt text */
export async function updateMediaAlt(mediaId: string, altText: string): Promise<void> {
  if (!isSupabaseConfigured) return;
  
  const { error } = await supabase
    .from('media')
    .update({ alt_text: altText })
    .eq('id', mediaId);
  
  if (error) throw error;
}

/** Replace binary keeping id + url stable */
export async function replaceMedia(mediaId: string, file: File): Promise<MediaItem> {
  if (!isSupabaseConfigured) throw new Error('Supabase not configured');

  const { data: existing, error: fetchErr } = await supabase
    .from('media')
    .select('*')
    .eq('id', mediaId)
    .single();
  if (fetchErr || !existing) throw fetchErr || new Error('Media not found');

  const { error: uploadError } = await supabase.storage
    .from(BUCKET)
    .upload(existing.filename, file, { cacheControl: '3600', upsert: true });
  if (uploadError) throw uploadError;

  const { data, error } = await supabase
    .from('media')
    .update({
      original_name: file.name,
      type: file.type,
      size: file.size,
      dimensions: null
    })
    .eq('id', mediaId)
    .select()
    .single();
  if (error) throw error;
  return data as MediaItem;
}
