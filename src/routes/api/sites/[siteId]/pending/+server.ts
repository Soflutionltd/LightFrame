/**
 * LIGHTFRAME — Ce qui attend une mise en ligne sur un site
 * GET /api/sites/:siteId/pending → pages dont le brouillon diffère de la version en ligne,
 *     pages jamais publiées, styles et menus en brouillon
 */

import type { RequestHandler } from './$types';
import { getServerDb, hasD1 } from '#lib/db/server.js';
import { pageUrlPath } from '#lib/db/redirects.js';
import { requireSiteAccess } from '#lib/server/site-access.js';
import type { PendingChanges } from '#lib/types/page.js';

export const GET: RequestHandler = async ({ params, locals }) => {
  await requireSiteAccess({ locals }, params.siteId, 'author');
  const empty: PendingChanges = { pages: [], styles: false, menus: [], stamp: '' };
  if (!hasD1()) return Response.json(empty);

  const db = getServerDb();
  const [pages, settings, menus, site] = await Promise.all([
    db.getPages(params.siteId),
    db.getSiteSettingsDrafts(params.siteId),
    db.getMenus(params.siteId),
    db.getSite(params.siteId)
  ]);
  const pending: PendingChanges = { pages: [], styles: settings.styles, menus: settings.menus, stamp: '' };
  const marks: unknown[] = [];
  for (const page of pages) {
    if (page.slug.startsWith('_')) continue;
    const online = page.status === 'published' && page.published_content;
    if (online && JSON.stringify(page.published_content) === JSON.stringify(page.content)) continue;
    pending.pages.push({
      page_id: page.id,
      title: page.title,
      path: pageUrlPath(page),
      state: online ? 'modified' : 'never_published',
      updated_at: page.updated_at
    });
    marks.push([page.id, page.revision ?? 0]);
  }
  for (const menu of menus) {
    if (settings.menus.includes(menu.name)) marks.push([menu.id, menu.items]);
  }
  if (settings.styles) marks.push(site?.global_styles ?? null);
  pending.stamp = JSON.stringify(marks);
  return Response.json(pending);
};
