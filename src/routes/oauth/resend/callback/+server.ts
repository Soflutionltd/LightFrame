/**
 * LIGHTFRAME — Retour de Resend après l'autorisation du propriétaire.
 *
 * Échange le code contre les jetons, déclare le domaine d'envoi et écrit ses DNS quand c'est
 * possible, puis rouvre Réglages > E-mails avec le résultat.
 */
import { error, redirect } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { getServerD1 } from '#lib/db/server.js';
import { finishConnect, pendingReturnTo, pendingSite, ResendConnectError } from '#lib/server/resend-connect.js';
import { instanceSecret, setupSiteDomain } from '#lib/server/resend-site.js';
import { requireSiteAccess } from '#lib/server/site-access.js';
import { isSiteInstance } from '#lib/server/site-loader.js';
import { m } from '#lib/paraglide/messages.js';

function withResendStatus(origin: string, backPath: string, status: 'connected' | 'denied' | 'error'): string {
	const target = new URL(backPath, origin);
	target.searchParams.set('resend', status);
	return `${target.pathname}${target.search}`;
}

export const GET: RequestHandler = async (event) => {
	if (!isSiteInstance()) throw error(404, 'Page introuvable');
	const userId = (event.locals.user as { id?: string } | undefined)?.id;
	if (!userId) throw redirect(303, '/admin/login');
	const db = getServerD1();
	const secret = instanceSecret();
	if (!db) throw error(503, m.common_db_unavailable());
	if (!secret) throw error(500, m.smtp_err_secret());

	// Le propriétaire seul règle l'envoi : contrôlé avant d'échanger le code et d'enregistrer les jetons.
	const pending = await pendingSite(db);
	if (!pending) throw redirect(303, '/admin');
	await requireSiteAccess(event, pending, 'owner');
	const back = (await pendingReturnTo(db)) ?? `/app/sites/${pending}/settings/email`;
	try {
		await finishConnect(db, secret, event.url, userId);
		await setupSiteDomain(db, secret, pending, event.url.hostname);
	} catch (err) {
		if (err instanceof ResendConnectError) {
			throw redirect(303, withResendStatus(event.url.origin, back, err.code === 'denied' ? 'denied' : 'error'));
		}
		throw err;
	}
	throw redirect(303, withResendStatus(event.url.origin, back, 'connected'));
};
