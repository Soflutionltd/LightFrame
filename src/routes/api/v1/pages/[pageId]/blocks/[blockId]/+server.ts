import { error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { z } from 'zod';
import { getServerDb } from '#lib/db/server.js';
import { assertSiteAccess, requireApiKey } from '#lib/server/v1/auth.js';
import { pageMutationResult } from '#lib/server/v1/response.js';
import { findBlock, patchBlock } from '#lib/server/v1/blocks.js';
import { updatePageDraft } from '#lib/server/cms/pages.js';

const patchSchema = z.object({
  props: z.record(z.string(), z.unknown()).optional(),
  styles: z.record(z.string(), z.string()).optional()
});

export const PATCH: RequestHandler = async ({ params, request, url }) => {
  const auth = await requireApiKey(request, 'pages:write');
  const db = getServerDb();
  const page = await db.getPage(params.pageId);
  if (!page) throw error(404, 'Page not found');
  assertSiteAccess(auth, page.site_id);
  const site = await db.getSite(page.site_id);
  if (!site || site.user_id !== auth.userId) throw error(404, 'Page not found');

  if (!findBlock(page.content?.blocks ?? [], params.blockId)) {
    throw error(404, 'Block not found');
  }

  const body = patchSchema.parse(await request.json());
  const content = patchBlock(page.content, params.blockId, body);
  const updated = await updatePageDraft(params.pageId, { content }, { editorId: auth.userId });
  const block = findBlock(updated.content.blocks ?? [], params.blockId);
  return Response.json({
    ...pageMutationResult(updated, site.slug, url.origin),
    block
  });
};
