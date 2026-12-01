import { error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { getServerDb } from '#lib/db/server.js';
import { assertSiteAccess, requireApiKey } from '#lib/server/v1/auth.js';
import { listPageVersions } from '#lib/server/cms/pages.js';

export const GET: RequestHandler = async ({ params, request }) => {
  const auth = await requireApiKey(request, 'pages:read');
  const db = getServerDb();
  const page = await db.getPage(params.pageId);
  if (!page) throw error(404, 'Page not found');
  assertSiteAccess(auth, page.site_id);
  const site = await db.getSite(page.site_id);
  if (!site || site.user_id !== auth.userId) throw error(404, 'Page not found');

  const versions = await listPageVersions(params.pageId);
  return Response.json({
    versions: versions.map((version) => ({
      id: version.id,
      version_name: version.version_name,
      created_by: version.created_by,
      created_at: version.created_at,
      kind: version.kind,
      edited_by: version.editors ?? [],
      block_count: version.content?.blocks?.length ?? 0
    }))
  });
};
