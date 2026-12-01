/**
 * GET/POST /api/sites/:siteId/menus
 */

import { error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { getServerDb, hasD1 } from '#lib/db/server.js';
import type { MenuItem } from '#lib/supabase/menus.js';
import { requireSiteAccess } from '#lib/server/site-access.js';
import { firstRefusedMenuUrl } from '#lib/utils/menu-links.js';
import { m } from '#lib/paraglide/messages.js';

export const GET: RequestHandler = async ({ params, locals }) => {
  await requireSiteAccess({ locals }, params.siteId, 'author');
  const menus = await getServerDb().getMenus(params.siteId);
  return Response.json({ menus, source: hasD1() ? 'd1' : 'supabase' });
};

export const POST: RequestHandler = async ({ params, request, locals }) => {
  await requireSiteAccess({ locals }, params.siteId, 'editor');
  if (!hasD1()) throw error(503, m.common_no_db());

  const body = (await request.json()) as { name?: string; slug?: string; items?: MenuItem[] };
  if (!body.name || !body.slug) throw error(400, m.menus_err_name_slug());
  const refused = firstRefusedMenuUrl(body.items ?? []);
  if (refused !== null) throw error(400, m.menus_err_link({ url: refused.slice(0, 80) }));

  const menu = await getServerDb().createMenu(
    params.siteId,
    body.name,
    body.slug,
    body.items
  );
  return Response.json(menu);
};
