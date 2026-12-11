import { error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { getServerDb, getServerStorage, hasR2 } from '#lib/db/server.js';
import { assertSiteAccess, requireApiKey } from '#lib/server/v1/auth.js';
import { mediaFileKeys } from '#lib/server/backup/before-change.js';
import { scheduleMediaCachePurge } from '#lib/server/media-cache.js';

export const POST: RequestHandler = async ({ params, request, url }) => {
  const auth = await requireApiKey(request, 'media:write');
  assertSiteAccess(auth, params.siteId);
  const site = await getServerDb().getSite(params.siteId);
  if (!site || site.user_id !== auth.userId) throw error(404, 'Site not found');
  if (!hasR2()) throw error(503, 'R2 storage required');

  const form = await request.formData();
  const file = form.get('file');
  if (!(file instanceof File)) throw error(400, 'file required');

  const storage = getServerStorage();
  const items = await storage.list(params.siteId);
  const existing = items.find((m) => m.id === params.mediaId);
  if (!existing) throw error(404, 'Media not found');

  const record = await storage.replace(params.mediaId, file);
  scheduleMediaCachePurge(mediaFileKeys(params.siteId, existing), url.origin);
  return Response.json(record);
};
