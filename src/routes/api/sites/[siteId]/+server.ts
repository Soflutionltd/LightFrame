/**
 * LIGHTFRAME — API site
 * PUT /api/sites/:siteId  → met à jour styles globaux / nom / SEO par défaut
 * DELETE /api/sites/:siteId → supprime le site
 */

import { error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { getServerDb, hasD1 } from '#lib/db/server.js';
import type { UpdateSitePayload } from '#lib/types/index.js';
import { requireSiteAccess } from '#lib/server/site-access.js';
import { sanitizeCustomCss } from '#lib/utils/custom-css.js';

export const PUT: RequestHandler = async ({ params, request, locals }) => {
	await requireSiteAccess({ locals }, params.siteId, 'admin');
	if (!hasD1()) throw error(503, 'Backend inscriptible requis (D1).');

	const body = (await request.json()) as UpdateSitePayload;
	const payload: UpdateSitePayload = {};
	if (body.name !== undefined) payload.name = body.name;
	if (body.global_styles !== undefined) {
		const styles = { ...body.global_styles };
		if (styles.customCss !== undefined) {
			const clean = sanitizeCustomCss(styles.customCss);
			if (clean) styles.customCss = clean;
			else delete styles.customCss;
		}
		payload.global_styles = styles;
	}
	if (body.seo_defaults !== undefined) payload.seo_defaults = body.seo_defaults;

	const db = getServerDb();
	const updated = await db.updateSite(params.siteId, payload);
	return Response.json(updated);
};

export const DELETE: RequestHandler = async ({ params, locals }) => {
	await requireSiteAccess({ locals }, params.siteId, 'owner');
	if (!hasD1()) throw error(503, 'Backend inscriptible requis (D1).');

	await getServerDb().deleteSite(params.siteId);
	return Response.json({ ok: true });
};
