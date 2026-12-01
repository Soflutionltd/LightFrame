import { error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { z } from 'zod';
import { getServerDb } from '#lib/db/server.js';
import { assertSiteAccess, requireApiKey } from '#lib/server/v1/auth.js';
import { pageMutationResult } from '#lib/server/v1/response.js';

const createSchema = z.object({
  title: z.string().min(1),
  slug: z.string().min(1),
  content: z
    .object({ blocks: z.array(z.record(z.string(), z.unknown())).optional() })
    .optional(),
  seo: z.record(z.string(), z.unknown()).optional(),
  is_homepage: z.boolean().optional(),
  status: z.enum(['draft', 'published']).optional()
});

export const GET: RequestHandler = async ({ params, request }) => {
  const auth = await requireApiKey(request, 'pages:read');
  assertSiteAccess(auth, params.siteId);
  const db = getServerDb();
  const site = await db.getSite(params.siteId);
  if (!site || site.user_id !== auth.userId) throw error(404, 'Site not found');
  const pages = await db.getPages(params.siteId);
  return Response.json({ pages });
};

export const POST: RequestHandler = async ({ params, request, url }) => {
  const auth = await requireApiKey(request, 'pages:write');
  assertSiteAccess(auth, params.siteId);
  const db = getServerDb();
  const site = await db.getSite(params.siteId);
  if (!site || site.user_id !== auth.userId) throw error(404, 'Site not found');

  const body = createSchema.parse(await request.json());
  const page = await db.createPage({
    site_id: params.siteId,
    title: body.title,
    slug: body.slug,
    content: (body.content as { blocks: never[] }) ?? { blocks: [] },
    seo: body.seo ?? {},
    is_homepage: body.is_homepage ?? false,
    status: body.status ?? 'draft'
  });
  return Response.json(pageMutationResult(page, site.slug, url.origin), { status: 201 });
};
