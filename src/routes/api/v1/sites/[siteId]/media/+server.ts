import { error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { getServerDb, getServerStorage, hasR2 } from '#lib/db/server.js';
import { assertSiteAccess, requireApiKey } from '#lib/server/v1/auth.js';

export const GET: RequestHandler = async ({ params, request }) => {
  const auth = await requireApiKey(request, 'media:read');
  assertSiteAccess(auth, params.siteId);
  const site = await getServerDb().getSite(params.siteId);
  if (!site || site.user_id !== auth.userId) throw error(404, 'Site not found');
  if (!hasR2()) throw error(503, 'R2 storage required');
  const items = await getServerStorage().list(params.siteId);
  return Response.json({ items });
};

export const POST: RequestHandler = async ({ params, request }) => {
  const auth = await requireApiKey(request, 'media:write');
  assertSiteAccess(auth, params.siteId);
  const site = await getServerDb().getSite(params.siteId);
  if (!site || site.user_id !== auth.userId) throw error(404, 'Site not found');
  if (!hasR2()) throw error(503, 'R2 storage required');

  const form = await request.formData();
  const file = form.get('file');
  if (!(file instanceof File)) throw error(400, 'file required');
  const record = await getServerStorage().upload(params.siteId, file);
  return Response.json(record, { status: 201 });
};
