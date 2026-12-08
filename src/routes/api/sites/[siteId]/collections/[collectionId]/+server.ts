/**
 * LIGHTFRAME - Collection API + items
 * GET/PUT/DELETE /api/sites/:siteId/collections/:collectionId
 * GET/POST       /api/sites/:siteId/collections/:collectionId/items  (via query? no — nested)
 */

import { error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { getServerDb, hasD1 } from '#lib/db/server.js';
import type { Collection } from '#lib/types/content.js';
import { requireSiteAccess } from '#lib/server/site-access.js';
import { m } from '#lib/paraglide/messages.js';
import { checkpointBefore } from '#lib/server/backup/before-change.js';

async function assertCollection(
  siteId: string,
  collectionId: string
) {
  const db = getServerDb();
  const collection = await db.getCollection(collectionId);
  if (!collection || collection.site_id !== siteId) throw error(404, m.coll_err_not_found());
  return { db, collection };
}

export const GET: RequestHandler = async ({ params, locals }) => {
  await requireSiteAccess({ locals }, params.siteId, 'author');
  const { db, collection } = await assertCollection(params.siteId, params.collectionId);
  const items = await db.getCollectionItems(params.collectionId);
  return Response.json({ collection, items });
};

export const PUT: RequestHandler = async ({ params, request, locals }) => {
  await requireSiteAccess({ locals }, params.siteId, 'admin');
  if (!hasD1()) throw error(503, m.common_no_db());

  await assertCollection(params.siteId, params.collectionId);
  const body = (await request.json()) as Partial<
    Pick<Collection, 'name' | 'slug' | 'description' | 'fields' | 'in_sidebar'>
  >;
  await getServerDb().updateCollection(params.collectionId, body);
  const collection = await getServerDb().getCollection(params.collectionId);
  return Response.json(collection);
};

export const DELETE: RequestHandler = async ({ params, locals }) => {
  const { userId } = await requireSiteAccess({ locals }, params.siteId, 'admin');
  if (!hasD1()) throw error(503, m.common_no_db());

  await assertCollection(params.siteId, params.collectionId);
  await checkpointBefore(params.siteId, 'delete', userId);
  await getServerDb().deleteCollection(params.collectionId);
  return Response.json({ ok: true });
};
