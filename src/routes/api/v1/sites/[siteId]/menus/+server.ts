import { error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { z } from 'zod';
import { menuItemsSchema } from '#lib/server/v1/menu-items.js';
import { getServerDb } from '#lib/db/server.js';
import { assertSiteAccess, requireApiKey } from '#lib/server/v1/auth.js';

const createSchema = z.object({
  name: z.string().min(1),
  slug: z.string().min(1),
  items: menuItemsSchema
    .optional()
});

export const GET: RequestHandler = async ({ params, request }) => {
  const auth = await requireApiKey(request, 'menus:read');
  assertSiteAccess(auth, params.siteId);
  const db = getServerDb();
  const site = await db.getSite(params.siteId);
  if (!site || site.user_id !== auth.userId) throw error(404, 'Site not found');
  return Response.json({ menus: await db.getMenus(params.siteId) });
};

export const POST: RequestHandler = async ({ params, request }) => {
  const auth = await requireApiKey(request, 'menus:write');
  assertSiteAccess(auth, params.siteId);
  const db = getServerDb();
  const site = await db.getSite(params.siteId);
  if (!site || site.user_id !== auth.userId) throw error(404, 'Site not found');
  const body = createSchema.parse(await request.json());
  // L'API v1 n'a pas de route pour publier les réglages : un menu créé par elle est en ligne tout de suite.
  const menu = await db.createMenu(params.siteId, body.name, body.slug, body.items as never, { online: true });
  return Response.json({ menu }, { status: 201 });
};
