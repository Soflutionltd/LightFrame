/**
 * LIGHTFRAME - Où les fichiers de la médiathèque sont utilisés
 * GET /api/sites/:siteId/media/usage → { usage: { <id du fichier>: [{ kind, title }] } }
 *
 * Un fichier absent de la réponse n'est cité par aucun contenu du site.
 */

import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { getServerD1, getServerStorage, hasR2 } from '#lib/db/server.js';
import { requireSiteAccess } from '#lib/server/site-access.js';
import { mediaUsage } from '#lib/server/media-usage.js';
import { m } from '#lib/paraglide/messages.js';

export const GET: RequestHandler = async ({ params, locals }) => {
  await requireSiteAccess({ locals }, params.siteId, 'author');
  const db = getServerD1();
  if (!hasR2() || !db) throw error(503, m.media_err_storage());
  const files = await getServerStorage().list(params.siteId);
  return json({ usage: await mediaUsage(db, params.siteId, files) }, { headers: { 'cache-control': 'private, no-store' } });
};
