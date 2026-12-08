/**
 * LIGHTFRAME - Publish page
 * POST /api/pages/:pageId/publish  → snapshot + copie brouillon → live
 */

import { error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { hasD1 } from '#lib/db/server.js';
import { publishPage, previewUrl } from '#lib/server/cms/pages.js';
import { requirePageAccess } from '#lib/server/site-access.js';
import { notifyIndexNow } from '#lib/server/indexnow.js';
import { publicPagePath } from '#lib/server/seo.js';
import { scheduleSpeedAudit } from '#lib/server/pagespeed.js';
import { scheduleSpeedScan } from '#lib/server/speed-scan.js';
import { schedulePublicCacheWarm } from '#lib/server/public-cache.js';
import { pageUrlPath } from '#lib/db/redirects.js';

export const POST: RequestHandler = async ({ params, locals, url, fetch }) => {
  const { userId, site } = await requirePageAccess({ locals }, params.pageId, 'editor');
  if (!hasD1()) throw error(503, 'Backend inscriptible requis (D1).');

  const page = await publishPage(params.pageId, { createdBy: userId });
  const publicPath = pageUrlPath(page);
  notifyIndexNow(page.site_id, url.origin, [publicPagePath(page)]);
  scheduleSpeedAudit(page.site_id, url.origin, publicPath);
  scheduleSpeedScan(page.site_id, url.origin, publicPath, fetch);
  schedulePublicCacheWarm(url.origin, publicPath, fetch);
  const preview_url = previewUrl(site.slug, page.slug, url.origin);

  return Response.json({ page, preview_url });
};
