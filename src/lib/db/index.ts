/**
 * LIGHTFRAME - Database Adapter Factory
 *
 * Deux points d'entrée selon le contexte d'exécution :
 *
 *  - CÔTÉ CLIENT (navigateur) : `import { db, auth, storage } from '#lib/db/index.js'`
 *    → toujours Supabase (le client navigateur + RLS). D1 est inaccessible au client.
 *
 *  - CÔTÉ SERVEUR (load/actions/api) : `import { getServerDb } from '#lib/db/server.js'`
 *    → D1 (store primaire self-host) si binding présent, sinon repli Supabase.
 *
 * Le modèle cible self-host (B) passe par `#lib/db/server.js`. Les proxies ci-dessous
 * restent le chemin client (Supabase uniquement).
 */

import type { LightframeAdapter, DatabaseAdapter, AuthAdapter, StorageAdapter } from './types';
import { createSupabaseAdapter } from './supabase-adapter';

// Re-export types
export type { DatabaseAdapter, AuthAdapter, StorageAdapter, LightframeAdapter } from './types';
export type { MediaItemRecord } from './types';

// Create the client adapter singleton (Supabase — seul backend accessible au navigateur)
let _adapter: LightframeAdapter | null = null;

function getAdapter(): LightframeAdapter {
  if (!_adapter) {
    _adapter = createSupabaseAdapter();
  }
  return _adapter;
}

/** Database operations (sites, pages, posts, collections, menus) */
export const db: DatabaseAdapter = new Proxy({} as DatabaseAdapter, {
  get(_, prop) {
    return (getAdapter().db as any)[prop];
  }
});

/** Authentication operations (signUp, signIn, signOut, etc.) */
export const auth: AuthAdapter = new Proxy({} as AuthAdapter, {
  get(_, prop) {
    return (getAdapter().auth as any)[prop];
  }
});

/** File storage operations (upload, list, delete) */
export const storage: StorageAdapter = new Proxy({} as StorageAdapter, {
  get(_, prop) {
    return (getAdapter().storage as any)[prop];
  }
});

/** Whether the backend is configured and available */
export const isConfigured: boolean = (() => {
  try {
    return getAdapter().isConfigured;
  } catch {
    return false;
  }
})();
