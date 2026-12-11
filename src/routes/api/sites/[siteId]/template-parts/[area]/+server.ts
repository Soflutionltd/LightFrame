/**
 * LIGHTFRAME — API d'une Template Part (header, footer, overlay).
 * GET    /api/sites/:siteId/template-parts/:area → lit la zone (ou null)
 * PUT    /api/sites/:siteId/template-parts/:area → enregistre le brouillon (option publish: true)
 * POST   /api/sites/:siteId/template-parts/:area → publie le brouillon courant
 * DELETE /api/sites/:siteId/template-parts/:area → supprime la zone (retour au gabarit par défaut)
 */
import { error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { getServerDb, hasD1 } from '#lib/db/server.js';
import { requireSiteAccess } from '#lib/server/site-access.js';
import { isTemplatePartArea, type PageContent } from '#lib/types/index.js';
import { UNSAFE_BLOCKS, unsafeBlockValue } from '#lib/server/mcp/block-safety.js';

function assertArea(area: string) {
	if (!isTemplatePartArea(area)) {
		throw error(400, 'Zone invalide (attendu : header, footer ou overlay).');
	}
	return area;
}

export const GET: RequestHandler = async ({ params, locals }) => {
	await requireSiteAccess({ locals }, params.siteId, 'author');
	const area = assertArea(params.area);
	if (!hasD1()) throw error(503, 'Backend inscriptible requis (D1).');
	const part = await getServerDb().getTemplatePart(params.siteId, area);
	return Response.json({ part });
};

export const PUT: RequestHandler = async ({ params, request, locals }) => {
	await requireSiteAccess({ locals }, params.siteId, 'admin');
	const area = assertArea(params.area);
	if (!hasD1()) throw error(503, 'Backend inscriptible requis (D1).');

	const body = (await request.json().catch(() => null)) as {
		title?: unknown;
		content?: PageContent;
		publish?: unknown;
	} | null;
	if (!body || !body.content || !Array.isArray(body.content.blocks)) {
		throw error(400, 'Contenu de blocs invalide.');
	}
	if (unsafeBlockValue(body.content.blocks) !== null) {
		throw error(400, UNSAFE_BLOCKS);
	}

	const title = typeof body.title === 'string' && body.title.trim() ? body.title.trim().slice(0, 120) : area;
	const part = await getServerDb().upsertTemplatePart(params.siteId, area, { blocks: body.content.blocks }, {
		title,
		publish: body.publish === true
	});
	return Response.json({ part });
};

export const POST: RequestHandler = async ({ params, locals }) => {
	await requireSiteAccess({ locals }, params.siteId, 'admin');
	const area = assertArea(params.area);
	if (!hasD1()) throw error(503, 'Backend inscriptible requis (D1).');

	const part = await getServerDb().publishTemplatePart(params.siteId, area);
	if (!part) throw error(404, 'Zone introuvable.');
	return Response.json({ part });
};

export const DELETE: RequestHandler = async ({ params, locals }) => {
	await requireSiteAccess({ locals }, params.siteId, 'admin');
	const area = assertArea(params.area);
	if (!hasD1()) throw error(503, 'Backend inscriptible requis (D1).');

	await getServerDb().deleteTemplatePart(params.siteId, area);
	return Response.json({ ok: true });
};
