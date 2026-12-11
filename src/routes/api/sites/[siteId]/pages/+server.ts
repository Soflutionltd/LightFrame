/**
 * LIGHTFRAME - API pages d'un site (liste et création)
 * GET  /api/sites/:siteId/pages  → liste les pages du site
 * POST /api/sites/:siteId/pages  → crée une page (`parent_id` facultatif : sous-page d'une autre)
 */

import { error } from '@sveltejs/kit';
import { publicText } from '#lib/content-i18n/public-text.js';
import { resolveSiteSettings } from '#lib/utils/site-settings.js';
import type { RequestHandler } from './$types';
import { getServerDb, hasD1 } from '#lib/db/server.js';
import type { CreatePagePayload } from '#lib/types/page.js';
import { requireSiteAccess } from '#lib/server/site-access.js';
import { throwPageTreeRefusal } from '#lib/server/page-tree-http.js';

export const GET: RequestHandler = async ({ params, locals, url }) => {
  if (!hasD1()) throw error(503, 'Backend inscriptible requis (D1).');
  await requireSiteAccess({ locals }, params.siteId, 'author');
  const includeContent = url.searchParams.get('content') !== 'false';
  const pages = includeContent
    ? await getServerDb().getPages(params.siteId)
    : await getServerDb().getPageSummaries(params.siteId);
  return Response.json({ pages }, { headers: { 'cache-control': 'private, no-store' } });
};

export const POST: RequestHandler = async ({ params, request, locals }) => {
  if (!hasD1()) throw error(503, 'Backend inscriptible requis (D1).');

  const body = (await request.json()) as Partial<CreatePagePayload>;
  const { site } = await requireSiteAccess(
    { locals },
    params.siteId,
    body.status === 'published' ? 'editor' : 'author'
  );
  if (body.slug === undefined) throw error(400, 'slug requis');
  // Sans titre : « Nouvelle page » dans la langue du site, pas dans celle du compte.
  const title = body.title?.trim() || publicText(resolveSiteSettings(site.settings).language, 'newPage');

  if (body.parent_id !== undefined && body.parent_id !== null && typeof body.parent_id !== 'string') throw error(400, 'parent_id invalide');

  const db = getServerDb();
  const created = await db
    .createPage({
      site_id: params.siteId,
      title,
      slug: body.slug,
      content: body.content ?? { blocks: [] },
      seo: body.seo ?? {},
      is_homepage: body.is_homepage ?? false,
      parent_id: body.parent_id ?? null,
      status: body.status ?? 'draft'
    })
    .catch(throwPageTreeRefusal);
  return Response.json(created);
};
