/**
 * LIGHTFRAME - Replace media binary (stable id + url)
 * POST /api/sites/:siteId/media/:mediaId/replace  multipart field "file"
 */

import { error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { getServerStorage, hasR2 } from '#lib/db/server.js';
import { requireSiteAccess } from '#lib/server/site-access.js';
import { m } from '#lib/paraglide/messages.js';

export const POST: RequestHandler = async ({ params, request, locals }) => {
  await requireSiteAccess({ locals }, params.siteId, 'author');
  if (!hasR2()) throw error(503, m.media_err_storage());

  const form = await request.formData();
  const file = form.get('file');
  if (!(file instanceof File)) throw error(400, m.media_err_no_file());

  const storage = getServerStorage();
  const items = await storage.list(params.siteId);
  const existing = items.find((item) => item.id === params.mediaId);
  if (!existing) throw error(404, m.media_err_not_found());

  const record = await storage.replace(params.mediaId, file);
  return Response.json(record);
};
