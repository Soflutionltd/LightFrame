import { error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { getServerDb } from '#lib/db/server.js';
import { assertSiteAccess, requireApiKey } from '#lib/server/v1/auth.js';
import { publishPage } from '#lib/server/cms/pages.js';
import { pageMutationResult } from '#lib/server/v1/response.js';
import { notifyIndexNow } from '#lib/server/indexnow.js';
import { publicPagePath } from '#lib/server/seo.js';
import { scheduleSpeedAudit } from '#lib/server/pagespeed.js';
import { scheduleSpeedScan } from '#lib/server/speed-scan.js';
import { schedulePublicCacheWarm } from '#lib/server/public-cache.js';
import { pageUrlPath } from '#lib/db/redirects.js';

export const POST: RequestHandler = async ({ params, request, url, fetch }) => {
  const auth = await requireApiKey(request, 'pages:write');
  const db = getServerDb();
  const existing = await db.getPage(params.pageId);
  if (!existing) throw error(404, 'Page not found');
  assertSiteAccess(auth, existing.site_id);
  const site = await db.getSite(existing.site_id);
  if (!site || site.user_id !== auth.userId) throw error(404, 'Page not found');

  const page = await publishPage(params.pageId, { createdBy: auth.userId });
  const publicPath = pageUrlPath(page);
  notifyIndexNow(page.site_id, url.origin, [publicPagePath(page)]);
  scheduleSpeedAudit(page.site_id, url.origin, publicPath);
  scheduleSpeedScan(page.site_id, url.origin, publicPath, fetch);
  schedulePublicCacheWarm(url.origin, publicPath, fetch);
  return Response.json(pageMutationResult(page, site.slug, url.origin));
};
