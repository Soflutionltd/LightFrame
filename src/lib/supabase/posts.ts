/**
 * LIGHTFRAME - Posts/Blog API
 * CRUD operations for blog posts
 */

import { supabase, isSupabaseConfigured } from './client';
import type { RichDoc } from '#lib/utils/rich-text.js';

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
  draft?: import('#lib/utils/post-draft.js').PostDraft | null;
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

/** Get all posts for a site */
export async function getSitePosts(siteId: string, status?: 'draft' | 'published'): Promise<Post[]> {
  if (!isSupabaseConfigured) return [];
  
  let query = supabase
    .from('posts')
    .select('*')
    .eq('site_id', siteId)
    .order('updated_at', { ascending: false });
  
  if (status) {
    query = query.eq('status', status);
  }
  
  const { data, error } = await query;
  if (error) throw error;
  return (data || []) as Post[];
}

/** Get a single post */
export async function getPost(postId: string): Promise<Post | null> {
  if (!isSupabaseConfigured) return null;
  
  const { data, error } = await supabase
    .from('posts')
    .select('*')
    .eq('id', postId)
    .single();
  
  if (error) return null;
  return data as Post;
}

/** Create a post */
export async function createPost(payload: CreatePostPayload): Promise<Post> {
  if (!isSupabaseConfigured) throw new Error('Supabase not configured');
  
  const { data: { user } } = await supabase.auth.getUser();
  
  const { data, error } = await supabase
    .from('posts')
    .insert({
      site_id: payload.site_id,
      title: payload.title,
      slug: payload.slug,
      content: payload.content || '',
      excerpt: payload.excerpt || '',
      featured_image: payload.featured_image || '',
      category: payload.category || '',
      tags: payload.tags || [],
      author_id: user?.id,
      status: payload.status || 'draft'
    })
    .select()
    .single();
  
  if (error) throw error;
  return data as Post;
}

/** Update a post */
export async function updatePost(postId: string, payload: Partial<CreatePostPayload>): Promise<Post> {
  if (!isSupabaseConfigured) throw new Error('Supabase not configured');
  
  const updates: Record<string, unknown> = { ...payload, updated_at: new Date().toISOString() };
  
  if (payload.status === 'published') {
    updates.published_at = new Date().toISOString();
  }
  
  const { data, error } = await supabase
    .from('posts')
    .update(updates)
    .eq('id', postId)
    .select()
    .single();
  
  if (error) throw error;
  return data as Post;
}

/** Delete a post */
export async function deletePost(postId: string): Promise<void> {
  if (!isSupabaseConfigured) return;
  
  const { error } = await supabase
    .from('posts')
    .delete()
    .eq('id', postId);
  
  if (error) throw error;
}
