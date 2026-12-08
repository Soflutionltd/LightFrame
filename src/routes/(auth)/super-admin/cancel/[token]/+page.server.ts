/**
 * LIGHTFRAME — Annuler un transfert du rôle de super administrateur depuis le lien de l'e-mail.
 *
 * Le lien n'annule rien à l'ouverture (les filtres de messagerie ouvrent les liens) : il faut cliquer.
 * Aucune connexion demandée : annuler ne donne aucun droit, et le titulaire doit pouvoir bloquer
 * une demande faite à son insu même si sa session lui a été volée.
 */
import { error, fail } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { getServerD1, getServerDb } from '#lib/db/server.js';
import { recordSecurityEvent, requestContext, securityDb } from '#lib/server/security/events.js';
import { cancelTransferByToken, findTransferByCancelToken } from '#lib/server/super-admin-transfer.js';
import { m } from '#lib/paraglide/messages.js';

function contentDb() {
	const db = getServerD1();
	if (!db) throw error(503, m.auth_invite_unavailable());
	return db;
}

export const load: PageServerLoad = async ({ params, setHeaders }) => {
	// Le jeton est dans l'adresse : jamais mis en cache.
	setHeaders({ 'cache-control': 'no-store' });
	const transfer = await findTransferByCancelToken(contentDb(), params.token);
	const site = transfer ? await getServerDb().getSite(transfer.siteId) : null;
	if (!transfer || !site) return { state: 'invalid' as const };
	return { state: 'pending' as const, siteName: site.name, email: transfer.toEmail };
};

export const actions: Actions = {
	default: async (event) => {
		const transfer = await cancelTransferByToken(contentDb(), event.params.token);
		if (!transfer) return fail(400, { message: m.sa_err_none() });
		const journal = securityDb();
		if (journal) {
			await recordSecurityEvent(journal, {
				kind: 'super_admin_transfer_cancelled',
				context: requestContext(event),
				siteId: transfer.siteId,
				userId: transfer.fromUserId,
				detail: { to: transfer.toEmail, via: 'email' }
			});
		}
		return { cancelled: true };
	}
};
