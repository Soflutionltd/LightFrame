/**
 * LIGHTFRAME — Sites cochés à l'accord OAuth : ceux que l'assistant pourra voir.
 *
 * Appelé par l'écran d'accord juste avant d'accepter. Seule la personne, connectée avec sa double
 * authentification, choisit ; les sites où elle n'a aucun rôle sont refusés.
 */
import { error, json } from '@sveltejs/kit';
import * as z from 'zod';
import type { RequestHandler } from './$types';
import { getServerD1 } from '#lib/db/server.js';
import { getAuth } from '#lib/server/auth-instance.js';
import { listSitesWithRole } from '#lib/server/mcp/assistant-sites.js';
import { setGrantedSites, type BatchD1 } from '#lib/server/mcp/site-grants.js';
import { recordSecurityEvent, requestContext, securityDb } from '#lib/server/security/events.js';

const bodySchema = z.object({
	clientId: z.string().min(1).max(2048),
	siteIds: z.array(z.string().min(1).max(200)).min(1).max(500)
});

export const POST: RequestHandler = async (event) => {
	const { locals, request, url } = event;
	const user = locals.user as { id?: string; email?: string; twoFactorEnabled?: boolean | null } | undefined;
	if (!user?.id) throw error(401, 'Not signed in');
	if (user.twoFactorEnabled !== true) throw error(403, 'Two-factor authentication required');

	const parsed = bodySchema.safeParse(await request.json().catch(() => null));
	if (!parsed.success) throw error(400, 'Choose at least one site');
	const { clientId, siteIds } = parsed.data;

	const auth = getAuth(url.origin);
	const db = getServerD1() as BatchD1 | null;
	if (!auth || !db) throw error(503, 'Service unavailable');
	// Un assistant inconnu du serveur d'autorisation ne reçoit rien.
	const known = await auth.api.getOAuthClientPublic({ query: { client_id: clientId }, headers: request.headers }).then(
		() => true,
		() => false
	);
	if (!known) throw error(400, 'Unknown assistant');

	const allowed = (await listSitesWithRole(user.id)).map(({ site }) => site.id);
	const chosen = siteIds.filter((siteId) => allowed.includes(siteId));
	if (chosen.length === 0) throw error(400, 'Choose at least one site');
	await setGrantedSites(db, { userId: user.id, clientId }, chosen, allowed);

	const journal = securityDb();
	if (journal) {
		for (const siteId of chosen) {
			await recordSecurityEvent(journal, {
				kind: 'assistant_site_granted',
				context: requestContext(event),
				siteId,
				userId: user.id,
				email: user.email ?? null,
				detail: { clientId, by: 'consent' }
			});
		}
	}
	return json({ sites: chosen.length });
};
