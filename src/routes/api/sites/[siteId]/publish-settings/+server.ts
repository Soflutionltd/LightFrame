/**
 * LIGHTFRAME — Publication des styles globaux et des menus
 * GET  /api/sites/:siteId/publish-settings  → brouillons en attente { styles, menus }
 * POST /api/sites/:siteId/publish-settings  → met en ligne styles + menus
 */

import { requestTranslation } from '#lib/server/content-i18n/context.js';
import { error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { getServerD1, getServerDb, hasD1 } from '#lib/db/server.js';
import { requireSiteAccess } from '#lib/server/site-access.js';
import { checkpointBefore } from '#lib/server/backup/before-change.js';

export const GET: RequestHandler = async ({ params, locals }) => {
  await requireSiteAccess({ locals }, params.siteId, 'author');
  if (!hasD1()) return Response.json({ styles: false, menus: [] });

  return Response.json(await getServerDb().getSiteSettingsDrafts(params.siteId));
};

export const POST: RequestHandler = async ({ params, locals }) => {
  const { userId } = await requireSiteAccess({ locals }, params.siteId, 'editor');
  if (!hasD1()) throw error(503, 'Backend inscriptible requis (D1).');
  // Styles et menus publiés changent tout le site d'un coup.
  await checkpointBefore(params.siteId, 'styles', userId);

  const db = getServerDb();
  await db.publishSiteSettings(params.siteId);
  const menus = await getServerD1()?.prepare('SELECT id FROM menus WHERE site_id = ?1').bind(params.siteId).all<{ id: string }>();
  await requestTranslation((menus?.results ?? []).map((row) => ({ siteId: params.siteId, type: 'menu' as const, id: row.id })), { now: true });
  return Response.json(await db.getSiteSettingsDrafts(params.siteId));
};
