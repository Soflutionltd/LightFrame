/**
 * LIGHTFRAME — Ordre manuel des œuvres
 * POST /api/sites/:siteId/artworks/reorder  { ids: string[] }
 * L'index dans `ids` devient le `sort_order`.
 */

import { error } from '@sveltejs/kit';
import { m } from '#lib/paraglide/messages.js';
import type { RequestHandler } from './$types';
import { getServerDb, hasD1 } from '#lib/db/server.js';
import { requireSiteAccess } from '#lib/server/site-access.js';
import { requireExtension } from '#lib/server/extensions.js';

export const POST: RequestHandler = async ({ params, request, locals }) => {
	const { site } = await requireSiteAccess({ locals }, params.siteId, 'author');
	requireExtension(site, 'gallery');
	if (!hasD1()) throw error(503, m.common_no_db());

	const body = (await request.json()) as { ids?: unknown };
	if (!Array.isArray(body.ids) || body.ids.some((id) => typeof id !== 'string')) {
		throw error(400, m.art_err_ids());
	}

	const db = getServerDb();
	const owned = new Set((await db.getArtworks(params.siteId)).map((a) => a.id));
	const ids = (body.ids as string[]).filter((id) => owned.has(id));

	await db.reorderArtworks(ids.map((id, index) => ({ id, sort_order: index })));
	return Response.json({ ok: true, count: ids.length });
};
