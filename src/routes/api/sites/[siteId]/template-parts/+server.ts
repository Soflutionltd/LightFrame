/**
 * LIGHTFRAME — API Template Parts (liste de toutes les zones globales du site).
 * GET /api/sites/:siteId/template-parts
 */
import { error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { getServerDb, hasD1 } from '#lib/db/server.js';
import { requireSiteAccess } from '#lib/server/site-access.js';

export const GET: RequestHandler = async ({ params, locals }) => {
	await requireSiteAccess({ locals }, params.siteId, 'author');
	if (!hasD1()) throw error(503, 'Backend inscriptible requis (D1).');
	const parts = await getServerDb().getTemplateParts(params.siteId);
	return Response.json({ parts });
};
