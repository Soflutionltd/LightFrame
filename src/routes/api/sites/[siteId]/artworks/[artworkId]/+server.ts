/**
 * LIGHTFRAME — API œuvre
 * GET    /api/sites/:siteId/artworks/:artworkId
 * PATCH  /api/sites/:siteId/artworks/:artworkId → mise à jour partielle
 * DELETE /api/sites/:siteId/artworks/:artworkId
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
import { checkpointBefore } from '#lib/server/backup/before-change.js';

/** Refuse une œuvre appartenant à un autre site (l'id seul ne suffit pas à autoriser). */
async function assertOwned(
	siteId: string,
	artworkId: string
) {
	const artwork = await getServerDb().getArtwork(artworkId);
	if (!artwork) throw error(404, m.art_err_not_found());
	if (artwork.site_id !== siteId) throw error(403, m.common_access_denied());
	return artwork;
}

export const GET: RequestHandler = async ({ params, locals }) => {
	const { site } = await requireSiteAccess({ locals }, params.siteId, 'author');
	requireExtension(site, 'gallery');
	const artwork = await assertOwned(params.siteId, params.artworkId);
	return Response.json({ artwork });
};

export const PATCH: RequestHandler = async ({ params, request, locals, url }) => {
	const { site } = await requireSiteAccess({ locals }, params.siteId, 'author');
	requireExtension(site, 'gallery');
	if (!hasD1()) throw error(503, m.common_no_db());
	const before = await assertOwned(params.siteId, params.artworkId);

	const body = (await request.json()) as Partial<CreateArtworkPayload>;
	const payload: Partial<CreateArtworkPayload> = {};
	const keys = [
		'title',
		'artist',
		'artist_id',
		'year',
		'medium',
		'dimensions',
		'price',
		'currency',
		'description',
		'featured_image',
		'status',
		'slug'
	] as const;

	for (const key of keys) {
		if (body[key] !== undefined) {
			// Réaffectation typée champ par champ : évite un cast global du body client.
			(payload as Record<string, unknown>)[key] = body[key];
		}
	}

	if (payload.title !== undefined && !String(payload.title).trim()) {
		throw error(400, m.art_title_required());
	}

	const artwork = await getServerDb().updateArtwork(params.artworkId, payload);
	notifyIndexNow(params.siteId, url.origin, [publicArtworkPath(before), publicArtworkPath(artwork)]);
	return Response.json({ artwork });
};

export const DELETE: RequestHandler = async ({ params, locals, url }) => {
	const { site, userId } = await requireSiteAccess({ locals }, params.siteId, 'editor');
	requireExtension(site, 'gallery');
	if (!hasD1()) throw error(503, m.common_no_db());
	const artwork = await assertOwned(params.siteId, params.artworkId);
	await checkpointBefore(params.siteId, 'delete', userId);

	await getServerDb().deleteArtwork(params.artworkId);
	notifyIndexNow(params.siteId, url.origin, [publicArtworkPath(artwork)]);
	return Response.json({ ok: true });
};
