/**
 * LIGHTFRAME - Service des médias R2 (même origine)
 * GET /r2/:key  → stream le binaire depuis le cache Edge ou le bucket R2.
 *
 * Évite d'exposer le bucket publiquement : self-host friendly.
 */

import { env } from 'cloudflare:workers';
import { error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { mediaSecurityHeaders } from '#lib/db/media-type.js';
import { BACKUP_PREFIX } from '#lib/server/backup/format.js';
import {
  etagMatches,
  matchMediaCache,
  MEDIA_CACHE_MAX_AGE_SECONDS,
  notModifiedResponse,
  storeMediaCache
} from '#lib/server/media-cache.js';
import { SPEED_REPORT_PREFIX, SPEED_SHARE_PREFIX } from '#lib/types/speed.js';

export const GET: RequestHandler = async ({ params, request, url }) => {
  const bucket = env.MEDIA_BUCKET;
  if (!bucket) throw error(404, 'Stockage média indisponible');

  const key = params.key;
  if (!key) throw error(404, 'Clé manquante');
  // Les sauvegardes du site vivent dans le même bucket : elles ne sont jamais servies au public.
  if (key.startsWith(BACKUP_PREFIX)) throw error(404, 'Fichier introuvable');
  // Rapports bruts des analyses de vitesse : lus seulement par l'administration.
  if (key.startsWith(SPEED_REPORT_PREFIX)) throw error(404, 'Fichier introuvable');
  // Comparaisons partagées : remises seulement par leur lien à jeton.
  if (key.startsWith(SPEED_SHARE_PREFIX)) throw error(404, 'Fichier introuvable');
  // Fichiers vendus par la boutique : remis seulement par lien de téléchargement, après paiement.
  if (/^[^/]+\/private-/.test(key)) throw error(404, 'Fichier introuvable');

  const cached = await matchMediaCache(request, url.origin, key);
  if (cached) return cached;

  const object = await bucket.get(key);
  if (!object) throw error(404, 'Fichier introuvable');

  const headers = new Headers();
  object.writeHttpMetadata(headers);
  const etag = object.httpEtag;
  headers.set('etag', etag);
  const cacheControl = headers.get('cache-control') || `public, max-age=${MEDIA_CACHE_MAX_AGE_SECONDS}, immutable`;
  headers.set('cache-control', cacheControl);
  for (const [name, value] of Object.entries(mediaSecurityHeaders(headers.get('content-type') ?? undefined))) {
    headers.set(name, value);
  }

  if (etagMatches(request.headers.get('if-none-match'), etag)) {
    return notModifiedResponse(etag, cacheControl, 'MISS');
  }

  headers.set('x-lf-cache', 'MISS');
  const response = new Response(object.body as ReadableStream, { status: 200, headers });
  if (!request.headers.has('range')) {
    storeMediaCache(url.origin, key, response);
  }
  return response;
};
