/**
 * LIGHTFRAME — Message court aux membres d'un site, sans salle temps réel
 * POST /api/sites/:siteId/presence/messages → enregistre le message ; les onglets le reçoivent à
 *      leur prochain signalement. Avec une salle, les messages passent par elle.
 */
import { error, json } from '@sveltejs/kit';
import { z } from 'zod';
import type { RequestHandler } from './$types';
import { getServerD1 } from '#lib/db/server.js';
import { MAX_MENTIONS, MAX_MESSAGE_BODY, normalizeBody, type SiteMessage } from '#lib/collab/site-protocol.js';
import type { BatchD1 } from '#lib/server/mcp/site-grants.js';
import { messageRateLimited, saveMessage } from '#lib/server/presence/store.js';
import { requireSiteAccess } from '#lib/server/site-access.js';
import { m } from '#lib/paraglide/messages.js';

const messageSchema = z.object({
	body: z.string().max(MAX_MESSAGE_BODY * 2),
	mentions: z.array(z.string().min(1).max(200)).max(MAX_MENTIONS)
});

export const POST: RequestHandler = async ({ params, locals, request }) => {
	const { site, userId } = await requireSiteAccess({ locals }, params.siteId, 'author');
	// JSON seulement : un autre site ne peut pas l'envoyer sans demande préalable du navigateur.
	if (!request.headers.get('content-type')?.startsWith('application/json')) throw error(415, m.common_invalid_request());
	const db = getServerD1() as BatchD1 | null;
	if (!db) throw error(503, m.presence_err_unavailable());
	const parsed = messageSchema.safeParse(await request.json().catch(() => null));
	const body = parsed.success ? normalizeBody(parsed.data.body) : '';
	if (!parsed.success || !body || body.length > MAX_MESSAGE_BODY) throw error(400, m.common_invalid_request());
	if (await messageRateLimited(db, site.id, userId)) throw error(429, m.presence_err_rate());
	const user = locals.user as { name?: string | null; email?: string | null } | undefined;
	const message: SiteMessage = {
		id: crypto.randomUUID(),
		userId,
		name: (user?.name?.trim() || user?.email || userId).slice(0, 80),
		body,
		mentions: [...new Set(parsed.data.mentions)].filter((id) => id !== userId),
		at: new Date().toISOString()
	};
	await saveMessage(db, site.id, message);
	return json({ message });
};
