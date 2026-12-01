/**
 * LIGHTFRAME — Téléchargement de l'export JSON du site.
 */
import { error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { getServerD1 } from '#lib/db/server.js';
import { m } from '#lib/paraglide/messages.js';
import { requireSiteAccess } from '#lib/server/site-access.js';
import { buildSiteExport, exportFilename } from '#lib/server/site-export.js';

export const GET: RequestHandler = async (event) => {
	const { site } = await requireSiteAccess(event, event.params.siteId, 'admin');
	const db = getServerD1();
	if (!db) error(503, m.exp_err_no_db());

	const now = new Date();
	const body = JSON.stringify(await buildSiteExport(db, site.id, now), null, 2);
	return new Response(body, {
		headers: {
			'content-type': 'application/json; charset=utf-8',
			'content-disposition': `attachment; filename="${exportFilename(site.slug, now)}"`,
			'cache-control': 'private, no-store'
		}
	});
};
