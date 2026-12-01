/**
 * LIGHTFRAME - Auth Helpers
 * Supabase authentication utilities
 */

import { supabase, isSupabaseConfigured } from './client';
import { goto } from '$app/navigation';
import { browser } from '$app/env';
import type { Profile } from '#lib/types/index.js';

export interface AuthUser {
  id: string;
  email: string;
  profile?: Profile;
}

/** Sign up with email and password */
export async function signUp(email: string, password: string, fullName?: string) {
  if (!isSupabaseConfigured) throw new Error('Supabase not configured');
  
  const { data, error } = await supabase.auth.signUp({
    email,
    password,
    options: {
      data: { full_name: fullName || '' }
    }
  });
  
  if (error) throw error;
  return data;
}

/** Sign in with email and password */
export async function signIn(email: string, password: string) {
  if (!isSupabaseConfigured) throw new Error('Supabase not configured');
  
  const { data, error } = await supabase.auth.signInWithPassword({
    email,
    password
  });
  
  if (error) throw error;
  return data;
}

/** Sign out */
export async function signOut() {
  if (!isSupabaseConfigured) return;
  
  const { error } = await supabase.auth.signOut();
  if (error) throw error;
  
  if (browser) {
    goto('/admin');
  }
}

/** Get current session */
export async function getSession() {
  if (!isSupabaseConfigured) return null;
  
  const { data: { session } } = await supabase.auth.getSession();
  return session;
}

/** Get current user */
export async function getUser() {
  if (!isSupabaseConfigured) return null;
  
  const { data: { user } } = await supabase.auth.getUser();
  return user;
}

/** Get user profile from profiles table */
export async function getProfile(userId: string): Promise<Profile | null> {
  if (!isSupabaseConfigured) return null;
  
  const { data, error } = await supabase
    .from('profiles')
    .select('*')
    .eq('id', userId)
    .single();
  
  if (error) return null;
  return data as Profile;
}

/** Listen to auth state changes */
export function onAuthStateChange(callback: (event: string, session: any) => void) {
  if (!isSupabaseConfigured) return { data: { subscription: { unsubscribe: () => {} } } };
  
  return supabase.auth.onAuthStateChange(callback);
}

/** Reset password */
export async function resetPassword(email: string) {
  if (!isSupabaseConfigured) throw new Error('Supabase not configured');
  
  const { error } = await supabase.auth.resetPasswordForEmail(email, {
    redirectTo: `${typeof window !== 'undefined' ? window.location.origin : ''}/callback?type=recovery`
  });
  
  if (error) throw error;
}
