import { error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { z } from 'zod';
import { getServerDb } from '#lib/db/server.js';
import { assertSiteAccess, requireApiKey } from '#lib/server/v1/auth.js';
import { pageMutationResult } from '#lib/server/v1/response.js';
import { replaceBlocks } from '#lib/server/v1/blocks.js';
import type { Block } from '#lib/types/widget.js';
import { updatePageDraft } from '#lib/server/cms/pages.js';

async function owned(pageId: string, userId: string) {
  const db = getServerDb();
  const page = await db.getPage(pageId);
  if (!page) throw error(404, 'Page not found');
  const site = await db.getSite(page.site_id);
  if (!site || site.user_id !== userId) throw error(404, 'Page not found');
  return { db, page, site };
}

export const GET: RequestHandler = async ({ params, request }) => {
  const auth = await requireApiKey(request, 'pages:read');
  const { page } = await owned(params.pageId, auth.userId);
  assertSiteAccess(auth, page.site_id);
  return Response.json({
    page_id: page.id,
    blocks: page.content?.blocks ?? [],
    published_blocks: page.published_content?.blocks ?? null,
    status: page.status
  });
};

const putSchema = z.object({
  blocks: z.array(z.record(z.string(), z.unknown()))
});

export const PUT: RequestHandler = async ({ params, request, url }) => {
  const auth = await requireApiKey(request, 'pages:write');
  const { page, site } = await owned(params.pageId, auth.userId);
  assertSiteAccess(auth, page.site_id);
  const body = putSchema.parse(await request.json());
  const content = replaceBlocks(page.content, body.blocks as unknown as Block[]);
  const updated = await updatePageDraft(params.pageId, { content }, { editorId: auth.userId });
  return Response.json(pageMutationResult(updated, site.slug, url.origin));
};
