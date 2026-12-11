/**
 * LIGHTFRAME - API média (suppression / alt)
 * DELETE /api/sites/:siteId/media/:mediaId  → supprime (R2 + métadonnées D1)
 * PATCH  /api/sites/:siteId/media/:mediaId  → met à jour le texte alternatif
 */

import { error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { getServerStorage, hasR2 } from '#lib/db/server.js';
import { requireSiteAccess } from '#lib/server/site-access.js';
import { m } from '#lib/paraglide/messages.js';
import { mediaFileKeys, protectFilesBefore } from '#lib/server/backup/before-change.js';
import { scheduleMediaCachePurge } from '#lib/server/media-cache.js';

/** Le média doit appartenir au site. La clé R2 vient de la base, jamais du client. */
async function findOwnedMedia(siteId: string, mediaId: string) {
  const storage = getServerStorage();
  const media = (await storage.list(siteId)).find((item) => item.id === mediaId);
  if (!media) throw error(404, m.media_err_not_found());
  return { storage, media };
}

export const DELETE: RequestHandler = async ({ params, locals, url }) => {
  const { userId } = await requireSiteAccess({ locals }, params.siteId, 'editor');
  if (!hasR2()) throw error(503, m.media_err_storage());

  const { storage, media } = await findOwnedMedia(params.siteId, params.mediaId);
  const keys = mediaFileKeys(params.siteId, media);
  // Le fichier et ses tailles réduites sont copiés dans un point de restauration avant de disparaître.
  await protectFilesBefore(params.siteId, keys, userId);
  await storage.delete(media.id, media.filename);
  scheduleMediaCachePurge(keys, url.origin);
  return Response.json({ ok: true });
};

export const PATCH: RequestHandler = async ({ params, request, locals }) => {
  await requireSiteAccess({ locals }, params.siteId, 'author');
  if (!hasR2()) throw error(503, m.media_err_storage());

  const body = (await request.json().catch(() => ({}))) as { alt_text?: unknown };
  if (body.alt_text !== undefined && typeof body.alt_text !== 'string') {
    throw error(400, m.media_err_alt_invalid());
  }
  const { storage } = await findOwnedMedia(params.siteId, params.mediaId);
  await storage.updateAlt(params.mediaId, (body.alt_text ?? '').trim().slice(0, 300));
  return Response.json({ ok: true });
};
