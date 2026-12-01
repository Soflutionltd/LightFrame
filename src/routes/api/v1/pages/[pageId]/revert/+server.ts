import { error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { z } from 'zod';
import { getServerDb } from '#lib/db/server.js';
import { assertSiteAccess, requireApiKey } from '#lib/server/v1/auth.js';
import { publishPage, revertPage } from '#lib/server/cms/pages.js';
import { pageMutationResult } from '#lib/server/v1/response.js';

const bodySchema = z.object({ versionId: z.string().optional(), publish: z.boolean().optional() });

export const POST: RequestHandler = async ({ params, request, url }) => {
  const auth = await requireApiKey(request, 'pages:write');
  const db = getServerDb();
  const existing = await db.getPage(params.pageId);
  if (!existing) throw error(404, 'Page not found');
  assertSiteAccess(auth, existing.site_id);
  const site = await db.getSite(existing.site_id);
  if (!site || site.user_id !== auth.userId) throw error(404, 'Page not found');

  const body = bodySchema.parse(await request.json().catch(() => ({})));
  const restored = await revertPage(params.pageId, body.versionId, { editorId: auth.userId });
  const page = body.publish
    ? await publishPage(params.pageId, { createdBy: auth.userId })
    : restored;
  return Response.json(pageMutationResult(page, site.slug, url.origin));
};
