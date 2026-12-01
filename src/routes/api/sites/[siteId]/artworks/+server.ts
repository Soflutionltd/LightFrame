/**
 * LIGHTFRAME — API œuvres d'un site
 * GET  /api/sites/:siteId/artworks → liste complète (admin)
 * POST /api/sites/:siteId/artworks → crée une œuvre (slug dérivé du titre)
 */

import { error } from '@sveltejs/kit';
import { m } from '#lib/paraglide/messages.js';
import type { RequestHandler } from './$types';
import { getServerDb, hasD1 } from '#lib/db/server.js';
import type { CreateArtworkPayload } from '#lib/db/types.js';
import { requireSiteAccess } from '#lib/server/site-access.js';
import { requireExtension } from '#lib/server/extensions.js';
import { notifyIndexNow } from '#lib/server/indexnow.js';
import { publicArtworkPath } from '#lib/db/redirects.js';

export const GET: RequestHandler = async ({ params, locals }) => {
	const { site } = await requireSiteAccess({ locals }, params.siteId, 'author');
	requireExtension(site, 'gallery');

	const artworks = await getServerDb().getArtworks(params.siteId);
	return Response.json({ artworks });
};

export const POST: RequestHandler = async ({ params, request, locals, url }) => {
	const { site } = await requireSiteAccess({ locals }, params.siteId, 'author');
	requireExtension(site, 'gallery');
	if (!hasD1()) throw error(503, m.common_no_db());

	const body = (await request.json()) as Partial<CreateArtworkPayload>;
	const title = typeof body.title === 'string' ? body.title.trim() : '';
	if (!title) throw error(400, m.art_title_required());

	const artwork = await getServerDb().createArtwork({
		site_id: params.siteId,
		title,
		artist: body.artist,
		year: body.year,
		medium: body.medium,
		dimensions: body.dimensions,
		price: body.price,
		currency: body.currency,
		description: body.description,
		featured_image: body.featured_image,
		status: body.status,
		slug: body.slug,
		artist_id: body.artist_id
	});

	notifyIndexNow(params.siteId, url.origin, [publicArtworkPath(artwork)]);
	return Response.json({ artwork }, { status: 201 });
};
