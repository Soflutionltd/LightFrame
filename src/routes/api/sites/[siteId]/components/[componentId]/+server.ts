/**
 * LIGHTFRAME — Suppression d'un composant synchronisé réutilisable.
 * DELETE /api/sites/:siteId/components/:componentId
 */
import { error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { getServerD1 } from '#lib/db/server.js';
import { requireSiteAccess } from '#lib/server/site-access.js';
import { deleteReusableComponent } from '#lib/server/reusable-components.js';

export const DELETE: RequestHandler = async ({ params, locals }) => {
	await requireSiteAccess({ locals }, params.siteId, 'author');
	const db = getServerD1();
	if (!db) throw error(503, 'Database unavailable');
	await deleteReusableComponent(db, params.siteId, params.componentId);
	return Response.json({ ok: true });
};
