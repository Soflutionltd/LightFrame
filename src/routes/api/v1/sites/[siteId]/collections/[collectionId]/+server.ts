import { error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { z } from 'zod';
import { getServerDb } from '#lib/db/server.js';
import { assertSiteAccess, requireApiKey } from '#lib/server/v1/auth.js';

async function owned(
  siteId: string,
  collectionId: string,
  userId: string
) {
  const db = getServerDb();
  const site = await db.getSite(siteId);
  if (!site || site.user_id !== userId) throw error(404, 'Site not found');
  const collection = await db.getCollection(collectionId);
  if (!collection || collection.site_id !== siteId) throw error(404, 'Collection not found');
  return { db, collection };
}

export const GET: RequestHandler = async ({ params, request }) => {
  const auth = await requireApiKey(request, 'collections:read');
  assertSiteAccess(auth, params.siteId);
  const { db, collection } = await owned(params.siteId, params.collectionId, auth.userId);
  const items = await db.getCollectionItems(params.collectionId);
  return Response.json({ collection, items });
};

export const PATCH: RequestHandler = async ({ params, request }) => {
  const auth = await requireApiKey(request, 'collections:write');
  assertSiteAccess(auth, params.siteId);
  const { db } = await owned(params.siteId, params.collectionId, auth.userId);
  const body = z
    .object({
      name: z.string().optional(),
      slug: z.string().optional(),
      description: z.string().optional(),
      fields: z.array(z.record(z.string(), z.unknown())).optional()
    })
    .parse(await request.json());
  await db.updateCollection(params.collectionId, body as never);
  return Response.json({ collection: await db.getCollection(params.collectionId) });
};

export const DELETE: RequestHandler = async ({ params, request }) => {
  const auth = await requireApiKey(request, 'collections:write');
  assertSiteAccess(auth, params.siteId);
  const { db } = await owned(params.siteId, params.collectionId, auth.userId);
  await db.deleteCollection(params.collectionId);
  return Response.json({ ok: true });
};
