/**
 * LIGHTFRAME — API des composants synchronisés réutilisables d'un site.
 * GET  /api/sites/:siteId/components -> liste les composants sauvegardés
 * POST /api/sites/:siteId/components -> crée ou met à jour un composant par slug
 */
import { error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { getServerD1 } from '#lib/db/server.js';
import { requireSiteAccess } from '#lib/server/site-access.js';
import { listReusableComponents, upsertReusableComponent } from '#lib/server/reusable-components.js';
import type { Block } from '#lib/types/index.js';

export const GET: RequestHandler = async ({ params, locals }) => {
	await requireSiteAccess({ locals }, params.siteId, 'author');
	const db = getServerD1();
	if (!db) return Response.json({ items: [] });
	const items = await listReusableComponents(db, params.siteId);
	return Response.json({ items });
};

export const POST: RequestHandler = async ({ params, request, locals }) => {
	await requireSiteAccess({ locals }, params.siteId, 'author');
	const db = getServerD1();
	if (!db) throw error(503, 'Database unavailable');

	const body = (await request.json().catch(() => null)) as {
		name?: string;
		slug?: string;
		blocks?: Block[];
	} | null;

	if (!body || typeof body.name !== 'string' || !body.name.trim() || !Array.isArray(body.blocks)) {
		throw error(400, 'Invalid component payload');
	}

	try {
		const saved = await upsertReusableComponent(db, params.siteId, {
			name: body.name,
			slug: body.slug,
			blocks: body.blocks
		});
		return Response.json({ item: saved }, { status: 201 });
	} catch (err) {
		throw error(400, err instanceof Error ? err.message : 'Unable to save component');
	}
};
