/**
 * LIGHTFRAME — Toggle SSO or revoke a specific agency Hub link on a site.
 * PATCH  /api/sites/:siteId/hub-links/:linkId  ({ allowSso: boolean })
 * DELETE /api/sites/:siteId/hub-links/:linkId
 */

import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { getServerD1, hasD1 } from '#lib/db/server.js';
import { requireSiteAccess } from '#lib/server/site-access.js';
import { revokeHubLink, updateHubLinkSso } from '#lib/server/hub/links.js';

export const PATCH: RequestHandler = async ({ locals, params, request }) => {
	if (!hasD1()) throw error(503, 'Database unavailable');
	const { userId, role, site } = await requireSiteAccess({ locals }, params.siteId, 'admin');
	const contentDb = getServerD1();
	if (!contentDb) throw error(503, 'Database unavailable');

	let body: { allowSso?: unknown };
	try {
		body = (await request.json()) as { allowSso?: unknown };
	} catch {
		throw error(400, 'Invalid JSON body');
	}
	if (typeof body.allowSso !== 'boolean') throw error(400, 'allowSso boolean is required');

	const result = await updateHubLinkSso(contentDb, {
		linkId: params.linkId,
		siteId: site.id,
		actorUserId: userId,
		actorRole: role,
		allowSso: body.allowSso
	});
	if (result === 'not_found') throw error(404, 'Hub link not found');
	if (result === 'forbidden') throw error(403, 'Not allowed to update this Hub link');

	return json({ ok: true, allowSso: body.allowSso });
};

export const DELETE: RequestHandler = async ({ locals, params }) => {
	if (!hasD1()) throw error(503, 'Database unavailable');
	const { userId, role, site } = await requireSiteAccess({ locals }, params.siteId, 'admin');
	const contentDb = getServerD1();
	if (!contentDb) throw error(503, 'Database unavailable');

	const result = await revokeHubLink(contentDb, {
		linkId: params.linkId,
		siteId: site.id,
		actorUserId: userId,
		actorRole: role
	});
	if (result === 'not_found') throw error(404, 'Hub link not found');
	if (result === 'forbidden') throw error(403, 'Not allowed to revoke this Hub link');

	return json({ ok: true });
};
