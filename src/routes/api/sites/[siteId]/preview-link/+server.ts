/**
 * LIGHTFRAME — Lien d'aperçu partageable
 * POST /api/sites/:siteId/preview-link → { url, expires_at }
 *
 * Le lien ouvre le site avec ses brouillons, sans compte, pendant 7 jours.
 * Réservé aux instances mono-site : le site y est servi à la racine.
 */

import { error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { hasD1 } from '#lib/db/server.js';
import { isSiteInstance } from '#lib/server/site-loader.js';
import { createPreviewToken } from '#lib/server/preview.js';
import { requireSiteAccess } from '#lib/server/site-access.js';

export const POST: RequestHandler = async ({ params, locals, url }) => {
  await requireSiteAccess({ locals }, params.siteId, 'author');
  if (!hasD1()) throw error(503, 'Backend inscriptible requis (D1).');
  if (!isSiteInstance()) {
    throw error(400, 'Le lien d’aperçu n’existe que pour un site servi à la racine de son domaine.');
  }

  const { token, expiresAt } = await createPreviewToken(params.siteId);
  return Response.json({ url: `${url.origin}/lf-preview/${token}`, expires_at: expiresAt.toISOString() });
};
