import { error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { z } from 'zod';
import { menuItemsSchema } from '#lib/server/v1/menu-items.js';
import { getServerDb } from '#lib/db/server.js';
import { assertSiteAccess, requireApiKey } from '#lib/server/v1/auth.js';

export const PATCH: RequestHandler = async ({ params, request }) => {
  const auth = await requireApiKey(request, 'menus:write');
  assertSiteAccess(auth, params.siteId);
  const db = getServerDb();
  const site = await db.getSite(params.siteId);
  if (!site || site.user_id !== auth.userId) throw error(404, 'Site not found');
  const menu = await db.getMenu(params.menuId);
  if (!menu || menu.site_id !== params.siteId) throw error(404, 'Menu not found');

  const body = z
    .object({
      items: menuItemsSchema
    })
    .parse(await request.json());

  await db.updateMenu(params.menuId, body.items as never);
  return Response.json({ menu: await db.getMenu(params.menuId) });
};

export const DELETE: RequestHandler = async ({ params, request }) => {
  const auth = await requireApiKey(request, 'menus:write');
  assertSiteAccess(auth, params.siteId);
  const db = getServerDb();
  const site = await db.getSite(params.siteId);
  if (!site || site.user_id !== auth.userId) throw error(404, 'Site not found');
  const menu = await db.getMenu(params.menuId);
  if (!menu || menu.site_id !== params.siteId) throw error(404, 'Menu not found');
  await db.deleteMenu(params.menuId);
  return Response.json({ ok: true });
};
