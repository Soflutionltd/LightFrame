/**
 * LIGHTFRAME - Résolveur d'adapter côté serveur
 *
 * Server-only (import dans `+page.server.ts`, `+layout.server.ts`, actions, `/api`).
 * Seule source de données : la base D1 (liaison CONTENT_DB, sinon AUTH_DB) et le
 * stockage R2 (MEDIA_BUCKET).
 *
 * Le binding D1 n'existe que sous Workers / `wrangler dev` / déploiement, pas en
 * simple `vite dev` : les appelants le vérifient avec `hasD1()` avant de lire.
 */

import { env } from 'cloudflare:workers';
import type { DatabaseAdapter, StorageAdapter } from './types';
import { createD1DatabaseAdapter, type D1Like } from './d1-adapter';
import { R2StorageAdapter } from './r2-adapter';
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

/** Binding D1 brut, pour les modules serveur qui gèrent leurs propres tables (ex. `inquiries`). `null` hors D1. */
export function getServerD1(): D1Like | null {
  return resolveD1();
}

/** True si le bucket R2 + une base D1 sont disponibles (stockage médias self-host). */
export function hasR2(): boolean {
  return Boolean(env.MEDIA_BUCKET) && hasD1();
}

const NO_D1 = 'Aucune base D1 : liaison CONTENT_DB ou AUTH_DB absente de la configuration du Worker.';

/** Adapter base de données côté serveur. */
export function getServerDb(): DatabaseAdapter {
  const d1 = resolveD1();
  if (!d1) throw new Error(NO_D1);
  return createD1DatabaseAdapter(d1);
}

/** Adapter stockage côté serveur (médias dans R2, fiches dans D1). */
export function getServerStorage(): StorageAdapter {
  const d1 = resolveD1();
  if (!d1) throw new Error(NO_D1);
  if (!env.MEDIA_BUCKET) throw new Error('Aucun stockage R2 : liaison MEDIA_BUCKET absente de la configuration du Worker.');
  return new R2StorageAdapter(env.MEDIA_BUCKET, d1, env.MEDIA_PUBLIC_URL || '');
}
