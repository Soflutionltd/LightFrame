import { error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { z } from 'zod';
import { getServerDb } from '#lib/db/server.js';
import { assertSiteAccess, requireApiKey } from '#lib/server/v1/auth.js';

export const POST: RequestHandler = async ({ params, request }) => {
  const auth = await requireApiKey(request, 'collections:write');
  assertSiteAccess(auth, params.siteId);
  const db = getServerDb();
  const site = await db.getSite(params.siteId);
  if (!site || site.user_id !== auth.userId) throw error(404, 'Site not found');
  const collection = await db.getCollection(params.collectionId);
  if (!collection || collection.site_id !== params.siteId) throw error(404, 'Collection not found');

  const body = z
    .object({
      data: z.record(z.string(), z.unknown()).default({}),
      status: z.enum(['draft', 'published']).default('published')
    })
    .parse(await request.json());
  const item = await db.createCollectionItem(params.collectionId, body.data, body.status);
  return Response.json({ item }, { status: 201 });
};
