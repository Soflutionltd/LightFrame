/**
 * LIGHTFRAME - Supabase Client
 * Singleton client for Supabase connection
 */

import { createClient } from '@supabase/supabase-js';
import { browser } from '$app/env';
import type { Block } from '#lib/types/index.js';

// Types for our database
export type Database = {
  public: {
    Tables: {
      profiles: {
        Row: {
          id: string;
          email: string;
          full_name: string | null;
          avatar_url: string | null;
          plan: 'free' | 'pro' | 'business';
          stripe_customer_id: string | null;
          stripe_subscription_id: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id: string;
          email: string;
          full_name?: string | null;
          avatar_url?: string | null;
          plan?: 'free' | 'pro' | 'business';
          stripe_customer_id?: string | null;
          stripe_subscription_id?: string | null;
        };
        Update: {
          email?: string;
          full_name?: string | null;
          avatar_url?: string | null;
          plan?: 'free' | 'pro' | 'business';
          stripe_customer_id?: string | null;
          stripe_subscription_id?: string | null;
          updated_at?: string;
        };
      };
      sites: {
        Row: {
          id: string;
          user_id: string;
          name: string;
          slug: string;
          custom_domain: string | null;
          favicon_url: string | null;
          global_styles: Record<string, unknown>;
          seo_defaults: {
            title?: string;
            description?: string;
            image?: string;
          };
          is_published: boolean;
          published_at: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          name: string;
          slug: string;
          custom_domain?: string | null;
          favicon_url?: string | null;
          global_styles?: Record<string, unknown>;
          seo_defaults?: Record<string, unknown>;
          is_published?: boolean;
          published_at?: string | null;
        };
        Update: {
          name?: string;
          slug?: string;
          custom_domain?: string | null;
          favicon_url?: string | null;
          global_styles?: Record<string, unknown>;
          seo_defaults?: Record<string, unknown>;
          is_published?: boolean;
          published_at?: string | null;
          updated_at?: string;
        };
      };
      pages: {
        Row: {
          id: string;
          site_id: string;
          title: string;
          slug: string;
          content: {
            blocks: Block[];
          };
          seo: {
            title?: string;
            description?: string;
            image?: string;
            noindex?: boolean;
          };
          is_homepage: boolean;
          status: 'draft' | 'published';
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          site_id: string;
          title: string;
          slug: string;
          content?: { blocks: Block[] };
          seo?: Record<string, unknown>;
          is_homepage?: boolean;
          status?: 'draft' | 'published';
        };
        Update: {
          title?: string;
          slug?: string;
          content?: { blocks: Block[] };
          seo?: Record<string, unknown>;
          is_homepage?: boolean;
          status?: 'draft' | 'published';
          updated_at?: string;
        };
      };
      media: {
        Row: {
          id: string;
          site_id: string;
          filename: string;
          original_name: string;
          url: string;
          type: string;
          size: number;
          dimensions: { width: number; height: number } | null;
          alt_text: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          site_id: string;
          filename: string;
          original_name: string;
          url: string;
          type: string;
          size: number;
          dimensions?: { width: number; height: number } | null;
          alt_text?: string | null;
        };
        Update: {
          filename?: string;
          alt_text?: string | null;
        };
      };
      templates: {
        Row: {
          id: string;
          name: string;
          slug: string;
          description: string | null;
          category: string;
          thumbnail_url: string | null;
          content: { blocks: Block[] };
          is_premium: boolean;
          created_at: string;
        };
        Insert: {
          id?: string;
          name: string;
          slug: string;
          description?: string | null;
          category: string;
          thumbnail_url?: string | null;
          content: { blocks: Block[] };
          is_premium?: boolean;
        };
        Update: {
          name?: string;
          slug?: string;
          description?: string | null;
          category?: string;
          thumbnail_url?: string | null;
          content?: { blocks: Block[] };
          is_premium?: boolean;
        };
      };
      page_versions: {
        Row: {
          id: string;
          page_id: string;
          content: { blocks: Block[] };
          version_name: string | null;
          created_by: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          page_id: string;
          content: { blocks: Block[] };
          version_name?: string | null;
          created_by?: string | null;
        };
        Update: {
          version_name?: string | null;
        };
      };
    };
  };
};

// Environment variables (PUBLIC_ prefix for client-side access)
const supabaseUrl = import.meta.env.PUBLIC_SUPABASE_URL || import.meta.env.VITE_SUPABASE_URL || '';
const supabaseAnonKey = import.meta.env.PUBLIC_SUPABASE_ANON_KEY || import.meta.env.VITE_SUPABASE_ANON_KEY || '';

// Only create client if credentials are available
// This prevents crashes when Supabase is not configured (e.g. demo mode)
const hasCredentials = supabaseUrl.length > 0 && supabaseAnonKey.length > 0;

if (!hasCredentials) {
  if (browser) {
    console.warn('Supabase environment variables not set. Running in demo mode.');
  }
}

// Create Supabase client (or a dummy placeholder)
// Using untyped client for flexibility - types are enforced at the API layer
export const supabase = hasCredentials
  ? createClient(supabaseUrl, supabaseAnonKey, {
      auth: {
        autoRefreshToken: true,
        persistSession: true,
        detectSessionInUrl: true
      }
    })
  : (null as unknown as ReturnType<typeof createClient>);

/** Whether Supabase is configured and available */
export const isSupabaseConfigured = hasCredentials;

// Export typed client for convenience
export type SupabaseClient = typeof supabase;
