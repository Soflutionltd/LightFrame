/**
 * LIGHTFRAME - Reprend une version (la plus récente par défaut) dans le brouillon, sans publier
 * POST /api/pages/:pageId/revert  { versionId?: string }
 */

import { error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { hasD1 } from '#lib/db/server.js';
import { revertPage, previewUrl } from '#lib/server/cms/pages.js';
import { requirePageAccess } from '#lib/server/site-access.js';

export const POST: RequestHandler = async ({ params, request, locals, url }) => {
  const { site, userId } = await requirePageAccess({ locals }, params.pageId, 'editor');
  if (!hasD1()) throw error(503, 'Backend inscriptible requis (D1).');

  const body = (await request.json().catch(() => ({}))) as { versionId?: string };
  const page = await revertPage(params.pageId, body.versionId, { editorId: userId });
  const preview_url = previewUrl(site.slug, page.slug, url.origin);

  return Response.json({ page, preview_url });
};
