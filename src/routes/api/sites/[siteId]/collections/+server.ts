/**
 * LIGHTFRAME - Collections API
 * GET/POST /api/sites/:siteId/collections
 */

import { error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { getServerDb, hasD1 } from '#lib/db/server.js';
import type { CollectionField } from '#lib/supabase/collections.js';
import { requireSiteAccess } from '#lib/server/site-access.js';
import { m } from '#lib/paraglide/messages.js';

export const GET: RequestHandler = async ({ params, locals }) => {
  await requireSiteAccess({ locals }, params.siteId, 'author');
  const collections = await getServerDb().getCollections(params.siteId);
  return Response.json({ collections, source: hasD1() ? 'd1' : 'supabase' });
};

export const POST: RequestHandler = async ({ params, request, locals }) => {
  await requireSiteAccess({ locals }, params.siteId, 'admin');
  if (!hasD1()) throw error(503, m.common_no_db());

  const body = (await request.json()) as {
    name?: string;
    slug?: string;
    fields?: CollectionField[];
  };
  if (!body.name || !body.slug) throw error(400, m.menus_err_name_slug());

  const collection = await getServerDb().createCollection(
    params.siteId,
    body.name,
    body.slug,
    body.fields
  );
  return Response.json(collection);
};
