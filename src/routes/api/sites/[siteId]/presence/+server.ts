/**
 * LIGHTFRAME — Présence dans l'administration d'un site
 * GET  /api/sites/:siteId/presence → mode (temps réel ou différé), membres du site (pour les mentions)
 * POST /api/sites/:siteId/presence → sans salle temps réel : l'onglet se signale (ou se retire avec
 *      `leave`) et reçoit qui est là, les assistants actifs et les derniers messages.
 * La connexion temps réel passe par /api/sites/:siteId/presence/live (voir collab/site-rooms.ts).
 */
import { env } from 'cloudflare:workers';
import { error, json } from '@sveltejs/kit';
import { z } from 'zod';
import type { RequestHandler } from './$types';
import { getServerD1 } from '#lib/db/server.js';
import { MAX_LABEL, MAX_PATH, isJoinablePath, type SiteMemberRef } from '#lib/collab/site-protocol.js';
import { hasPageRooms } from '#lib/server/collab/rooms.js';
import type { BatchD1 } from '#lib/server/mcp/site-grants.js';
import { activeAssistants, recentMessages, signalPresence } from '#lib/server/presence/store.js';
import { listSiteMembers } from '#lib/server/site-members.js';
import { requireSiteAccess } from '#lib/server/site-access.js';
import { m } from '#lib/paraglide/messages.js';

function databases(): { content: BatchD1; auth: D1Database } {
	const content = getServerD1() as BatchD1 | null;
	const auth = env.AUTH_DB;
	if (!content || !auth) throw error(503, m.presence_err_unavailable());
	return { content, auth };
}

export const GET: RequestHandler = async ({ params, locals }) => {
	const { site, userId } = await requireSiteAccess({ locals }, params.siteId, 'author');
	const members: SiteMemberRef[] = (await listSiteMembers(databases(), site)).map((member) => ({ userId: member.userId, name: member.name }));
	return json({ live: hasPageRooms(), you: userId, members });
};

const signalSchema = z.object({
	client: z.string().regex(/^[A-Za-z0-9-]{8,64}$/),
	path: z.string().max(MAX_PATH),
	label: z.string().max(MAX_LABEL),
	idle: z.boolean(),
	leave: z.boolean().optional()
});

export const POST: RequestHandler = async ({ params, locals, request }) => {
	const { site, userId } = await requireSiteAccess({ locals }, params.siteId, 'author');
	// JSON seulement : un autre site ne peut pas l'envoyer sans demande préalable du navigateur.
	if (!request.headers.get('content-type')?.startsWith('application/json')) throw error(415, m.common_invalid_request());
	const parsed = signalSchema.safeParse(await request.json().catch(() => null));
	if (!parsed.success) throw error(400, m.common_invalid_request());
	const user = locals.user as { name?: string | null; email?: string | null } | undefined;
	const dbs = databases();
	const people = await signalPresence(dbs.content, site.id, {
		clientId: parsed.data.client,
		userId,
		name: (user?.name?.trim() || user?.email || userId).slice(0, 80),
		// Un écran hors de l'administration de ce site n'est pas montré : personne ne peut y être envoyé.
		path: isJoinablePath(parsed.data.path, site.id) ? parsed.data.path : '',
		label: parsed.data.label.trim(),
		idle: parsed.data.idle,
		leave: parsed.data.leave
	});
	if (parsed.data.leave) return json({ ok: true });
	const [assistants, messages] = await Promise.all([activeAssistants(dbs, site.id), recentMessages(dbs.content, site.id)]);
	return json({ people, assistants, messages });
};
