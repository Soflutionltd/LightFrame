/**
 * PUT/DELETE /api/sites/:siteId/collections/:collectionId/items/:itemId
 */

import { error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { getServerDb, hasD1 } from '#lib/db/server.js';
import { requireSiteAccess } from '#lib/server/site-access.js';
import { m } from '#lib/paraglide/messages.js';

/** L'élément doit appartenir à cette collection, et la collection à ce site. */
async function assertItem(
  siteId: string,
  collectionId: string,
  itemId: string
) {
  const db = getServerDb();
  const collection = await db.getCollection(collectionId);
  if (!collection || collection.site_id !== siteId) throw error(404, m.coll_err_not_found());
  const items = await db.getCollectionItems(collectionId);
  if (!items.some((item) => item.id === itemId)) throw error(404, m.coll_err_item_not_found());
  return db;
}

export const PUT: RequestHandler = async ({ params, request, locals }) => {
  await requireSiteAccess({ locals }, params.siteId, 'author');
  if (!hasD1()) throw error(503, m.common_no_db());

  const db = await assertItem(params.siteId, params.collectionId, params.itemId);
  const body = (await request.json()) as { data?: Record<string, unknown>; status?: 'draft' | 'published' };
  const status = body.status === 'published' || body.status === 'draft' ? body.status : undefined;
  await db.updateCollectionItem(params.itemId, body.data ?? {}, status);
  return Response.json({ ok: true });
};

export const DELETE: RequestHandler = async ({ params, locals }) => {
  await requireSiteAccess({ locals }, params.siteId, 'editor');
  if (!hasD1()) throw error(503, m.common_no_db());

  const db = await assertItem(params.siteId, params.collectionId, params.itemId);
  await db.deleteCollectionItem(params.itemId);
  return Response.json({ ok: true });
};
