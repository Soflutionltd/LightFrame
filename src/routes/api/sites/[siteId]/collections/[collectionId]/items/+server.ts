/**
 * POST /api/sites/:siteId/collections/:collectionId/items
 */

import { error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { getServerDb, hasD1 } from '#lib/db/server.js';
import { requireSiteAccess } from '#lib/server/site-access.js';
import { m } from '#lib/paraglide/messages.js';

export const POST: RequestHandler = async ({ params, request, locals }) => {
  await requireSiteAccess({ locals }, params.siteId, 'author');
  if (!hasD1()) throw error(503, m.common_no_db());

  const db = getServerDb();
  const collection = await db.getCollection(params.collectionId);
  if (!collection || collection.site_id !== params.siteId) throw error(404, m.coll_err_not_found());

  const body = (await request.json()) as { data?: Record<string, unknown>; status?: 'draft' | 'published' };
  const status = body.status === 'published' || body.status === 'draft' ? body.status : 'published';
  const item = await db.createCollectionItem(params.collectionId, body.data ?? {}, status);
  return Response.json(item);
};
