import { error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { z } from 'zod';
import { getServerDb } from '#lib/db/server.js';
import { assertSiteAccess, requireApiKey } from '#lib/server/v1/auth.js';

const createSchema = z.object({
  name: z.string().min(1),
  slug: z.string().min(1),
  fields: z
    .array(
      z.object({
        key: z.string(),
        label: z.string(),
        type: z.string()
      })
    )
    .optional()
});

export const GET: RequestHandler = async ({ params, request }) => {
  const auth = await requireApiKey(request, 'collections:read');
  assertSiteAccess(auth, params.siteId);
  const db = getServerDb();
  const site = await db.getSite(params.siteId);
  if (!site || site.user_id !== auth.userId) throw error(404, 'Site not found');
  return Response.json({ collections: await db.getCollections(params.siteId) });
};

export const POST: RequestHandler = async ({ params, request }) => {
  const auth = await requireApiKey(request, 'collections:write');
  assertSiteAccess(auth, params.siteId);
  const db = getServerDb();
  const site = await db.getSite(params.siteId);
  if (!site || site.user_id !== auth.userId) throw error(404, 'Site not found');
  const body = createSchema.parse(await request.json());
  const collection = await db.createCollection(
    params.siteId,
    body.name,
    body.slug,
    body.fields as never
  );
  return Response.json({ collection }, { status: 201 });
};
