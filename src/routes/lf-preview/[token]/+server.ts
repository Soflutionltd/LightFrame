/**
 * LIGHTFRAME — Entrée d'un lien d'aperçu partagé.
 * GET /lf-preview/:token → mémorise le jeton (cookie jusqu'à expiration) puis ouvre l'accueil,
 * ou la page du site donnée par `?to=/chemin`.
 */

import { error, redirect } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { resolvePrimarySite } from '#lib/server/site-loader.js';
import { previewLandingPath, previewLinkAccessUntil, setPreviewCookie } from '#lib/server/preview.js';

export const GET: RequestHandler = async ({ params, cookies, url, setHeaders }) => {
  setHeaders({ 'cache-control': 'private, no-store', 'x-robots-tag': 'noindex, nofollow' });

  const site = await resolvePrimarySite();
  if (!site) throw error(404, 'Page introuvable');

  const expiresAt = await previewLinkAccessUntil(params.token, site.id);
  if (!expiresAt) throw error(404, 'Ce lien d’aperçu est invalide, a expiré ou a été retiré.');

  setPreviewCookie(cookies, url, params.token, expiresAt);
  throw redirect(303, previewLandingPath(url.searchParams.get('to')));
};
