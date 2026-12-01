/**
 * LIGHTFRAME - Accord donné à un assistant IA avant une mise en ligne.
 *
 * L'assistant ne peut pas ouvrir cette page : elle demande la session de la personne, et la demande
 * doit être la sienne. Accepter ne fait rien d'autre que marquer la demande ; c'est l'assistant
 * qui rappelle ensuite son outil, une seule fois, pour exactement ce qui est montré ici.
 */
import { error, fail } from '@sveltejs/kit';
import type { Actions, PageServerLoad, RequestEvent } from './$types';
import { getServerD1 } from '#lib/db/server.js';
import { decideApproval, findApproval, isExpired } from '#lib/server/mcp/approvals.js';
import { requireSiteAccess } from '#lib/server/site-access.js';
import { m } from '#lib/paraglide/messages.js';

async function approvalOf(event: RequestEvent) {
	const { userId } = await requireSiteAccess(event, event.params.siteId, 'author');
	const db = getServerD1();
	if (!db) throw error(503, m.common_db_unavailable());
	const approval = await findApproval(db, event.params.approvalId, userId);
	// Demande d'un autre compte ou d'un autre site : même réponse qu'une demande inconnue.
	if (!approval || approval.siteId !== event.params.siteId) throw error(404, m.apv_not_found());
	return { db, userId, approval };
}

export const load: PageServerLoad = async (event) => {
	const { approval } = await approvalOf(event);
	return {
		details: approval.details,
		status: approval.status === 'pending' && isExpired(approval) ? ('expired' as const) : approval.status
	};
};

async function decide(event: RequestEvent, accept: boolean) {
	const { db, userId, approval } = await approvalOf(event);
	const decided = await decideApproval(db, approval.id, userId, accept);
	if (!decided) return fail(409, { message: m.apv_done() });
	return { decided: true };
}

export const actions: Actions = {
	accept: (event) => decide(event, true),
	refuse: (event) => decide(event, false)
};
