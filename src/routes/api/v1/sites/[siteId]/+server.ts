import { error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { getServerDb } from '#lib/db/server.js';
import { assertSiteAccess, requireApiKey } from '#lib/server/v1/auth.js';

export const GET: RequestHandler = async ({ params, request }) => {
  const auth = await requireApiKey(request, 'sites:read');
  assertSiteAccess(auth, params.siteId);
  const site = await getServerDb().getSite(params.siteId);
  if (!site || site.user_id !== auth.userId) throw error(404, 'Site not found');
  return Response.json({ site });
};
