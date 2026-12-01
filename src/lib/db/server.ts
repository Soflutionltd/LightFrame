/**
 * LIGHTFRAME - Résolveur d'adapter côté serveur
 *
 * Server-only (import dans `+page.server.ts`, `+layout.server.ts`, actions, `/api`).
 * Choisit la source de données selon l'environnement Cloudflare :
 *   1. D1 présent (binding)  → store primaire self-host (lecture + écriture)
 *   2. sinon Supabase configuré → mode SaaS / dev
 *
 * Le binding D1 n'existe que sous Workers / `wrangler pages dev` / déploiement,
 * pas en simple `vite dev`.
 */

import { env } from 'cloudflare:workers';
import type { DatabaseAdapter, StorageAdapter } from './types';
import { createD1DatabaseAdapter, type D1Like } from './d1-adapter';
import { R2StorageAdapter } from './r2-adapter';
import { createSupabaseAdapter } from './supabase-adapter';
import { withPublicCachePurge } from '../server/public-cache';
import { withTiming } from '../server/timing';

/** Récupère le binding D1 dédié au contenu (CONTENT_DB), repli sur AUTH_DB (mono-base self-host). */
function resolveD1(): D1Like | null {
  const db = env.CONTENT_DB || env.AUTH_DB || null;
  // Toute écriture de contenu public vide le cache des pages (sans effet si le cache est inactif).
  // Chaque requête à la base est aussi comptée sur la requête HTTP en cours (en-tête Server-Timing).
  return db ? withTiming(withPublicCachePurge(db)) : null;
}

/** True si une base D1 est disponible (donc mode self-host edge). */
export function hasD1(): boolean {
  return resolveD1() !== null;
}

/**
 * Binding D1 brut, pour les modules serveur qui gèrent des tables absentes du
 * chemin Supabase historique (ex. `inquiries`). Renvoie `null` hors D1.
 */
export function getServerD1(): D1Like | null {
  return resolveD1();
}

/** True si le bucket R2 + une base D1 sont disponibles (stockage médias self-host). */
export function hasR2(): boolean {
  return Boolean(env.MEDIA_BUCKET) && hasD1();
}

/** Nom de la source de données active (debug/diagnostic). */
export function activeSource(): 'd1' | 'supabase' {
  return hasD1() ? 'd1' : 'supabase';
}

/** Adapter base de données côté serveur (D1 prioritaire, repli Supabase). */
export function getServerDb(): DatabaseAdapter {
  const d1 = resolveD1();
  if (d1) return createD1DatabaseAdapter(d1);
  return createSupabaseAdapter().db;
}

/** Adapter stockage côté serveur (R2 prioritaire, repli Supabase Storage). */
export function getServerStorage(): StorageAdapter {
  const d1 = resolveD1();
  if (env.MEDIA_BUCKET && d1) {
    const publicUrl = env.MEDIA_PUBLIC_URL || '';
    return new R2StorageAdapter(env.MEDIA_BUCKET, d1, publicUrl);
  }
  return createSupabaseAdapter().storage;
}
