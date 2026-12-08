import { error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { z } from 'zod';
import { getServerDb } from '#lib/db/server.js';
import { assertSiteAccess, requireApiKey } from '#lib/server/v1/auth.js';
import { pageMutationResult } from '#lib/server/v1/response.js';
import { updatePageDraft } from '#lib/server/cms/pages.js';
import { throwPageTreeRefusal } from '#lib/server/page-tree-http.js';
import { checkpointBefore } from '#lib/server/backup/before-change.js';

const patchSchema = z.object({
  title: z.string().min(1).optional(),
  slug: z.string().min(1).optional(),
  seo: z.record(z.string(), z.unknown()).optional(),
  is_homepage: z.boolean().optional(),
  confirm: z.literal(true).optional()
});

async function loadOwnedPage(
  pageId: string,
  userId: string,
  keySiteId: string | null
) {
  const db = getServerDb();
  const page = await db.getPage(pageId);
  if (!page) throw error(404, 'Page not found');
  if (keySiteId && keySiteId !== page.site_id) throw error(403, 'API key is not allowed for this site');
  const site = await db.getSite(page.site_id);
  if (!site || site.user_id !== userId) throw error(404, 'Page not found');
  return { db, page, site };
}

export const GET: RequestHandler = async ({ params, request }) => {
  const auth = await requireApiKey(request, 'pages:read');
  const { page, site } = await loadOwnedPage(params.pageId, auth.userId, auth.siteId);
  assertSiteAccess(auth, page.site_id);
  return Response.json({ page, site_slug: site.slug });
};

export const PATCH: RequestHandler = async ({ params, request, url }) => {
  const auth = await requireApiKey(request, 'pages:write');
  const { page, site } = await loadOwnedPage(params.pageId, auth.userId, auth.siteId);
  assertSiteAccess(auth, page.site_id);
  const body = patchSchema.parse(await request.json());
  const updated = await updatePageDraft(params.pageId, {
    title: body.title,
    slug: body.slug,
    seo: body.seo,
    is_homepage: body.is_homepage
  }, { editorId: auth.userId }).catch(throwPageTreeRefusal);
  return Response.json(pageMutationResult(updated, site.slug, url.origin));
};

export const DELETE: RequestHandler = async ({ params, request }) => {
  const auth = await requireApiKey(request, 'pages:write');
  const body = z
    .object({ confirm: z.literal(true) })
    .parse(await request.json().catch(() => ({})));
  if (!body.confirm) throw error(400, 'DELETE requires { "confirm": true }');

  const { db, page } = await loadOwnedPage(params.pageId, auth.userId, auth.siteId);
  assertSiteAccess(auth, page.site_id);
  await checkpointBefore(page.site_id, 'delete', auth.userId);
  await db.deletePage(params.pageId).catch(throwPageTreeRefusal);
  return Response.json({ ok: true, deleted_id: params.pageId });
};
