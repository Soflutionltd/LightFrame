/**
 * PUT/DELETE /api/sites/:siteId/menus/:menuId
 */

import { error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { getServerDb, hasD1 } from '#lib/db/server.js';
import type { MenuItem } from '#lib/supabase/menus.js';
import { requireSiteAccess } from '#lib/server/site-access.js';
import { firstRefusedMenuUrl, menuUrls } from '#lib/utils/menu-links.js';
import { m } from '#lib/paraglide/messages.js';

export const PUT: RequestHandler = async ({ params, request, locals }) => {
  await requireSiteAccess({ locals }, params.siteId, 'editor');
  if (!hasD1()) throw error(503, m.common_no_db());

  const db = getServerDb();
  const menu = await db.getMenu(params.menuId);
  if (!menu || menu.site_id !== params.siteId) throw error(404, m.menus_err_not_found());

  const body = (await request.json()) as { items?: MenuItem[] };
  if (!Array.isArray(body.items)) throw error(400, m.menus_err_items());
  const refused = firstRefusedMenuUrl(body.items, new Set(menuUrls([...menu.items, ...(menu.published_items ?? [])])));
  if (refused !== null) throw error(400, m.menus_err_link({ url: refused.slice(0, 80) }));
  await db.updateMenu(params.menuId, body.items);
  return Response.json(await db.getMenu(params.menuId));
};

export const DELETE: RequestHandler = async ({ params, locals }) => {
  await requireSiteAccess({ locals }, params.siteId, 'editor');
  if (!hasD1()) throw error(503, m.common_no_db());

  const db = getServerDb();
  const menu = await db.getMenu(params.menuId);
  if (!menu || menu.site_id !== params.siteId) throw error(404, m.menus_err_not_found());

  await db.deleteMenu(params.menuId);
  return Response.json({ ok: true });
};
