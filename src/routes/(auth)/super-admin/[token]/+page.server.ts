/**
 * LIGHTFRAME — Le remplaçant désigné confirme le rôle de super administrateur.
 *
 * Sans compte : il le crée avec l'adresse désignée (non modifiable), puis se connecte et active la
 * double authentification. Connecté à cette adresse, double authentification active : il reçoit un
 * code par e-mail et confirme avec ce code et son code de double authentification.
 */
import { env } from 'cloudflare:workers';
import { error, fail } from '@sveltejs/kit';
import { APIError } from 'better-auth/api';
import type { Actions, PageServerLoad, RequestEvent } from './$types';
import { getServerD1, getServerDb } from '#lib/db/server.js';
import { getAuth } from '#lib/server/auth-instance.js';
import { INVITATION_HEADER } from '#lib/auth.js';
import { sendSuperAdminCodeEmail, sendSuperAdminDoneEmail } from '#lib/server/email.js';
import { recordSecurityEvent, requestContext, securityDb } from '#lib/server/security/events.js';
import type { MembersBatchDb } from '#lib/server/site-members.js';
import { isSiteInstance } from '#lib/server/site-loader.js';
import { StepUpError, verifySessionTotp } from '#lib/server/step-up.js';
import {
	TRANSFER_CODE_MINUTES,
	TransferError,
	finalizeTransfer,
	findTransferByToken,
	issueSuccessorCode
} from '#lib/server/super-admin-transfer.js';
import { m } from '#lib/paraglide/messages.js';
import { newPasswordError } from '#lib/utils/password-limits.js';

function contentDb(): MembersBatchDb {
	const db = getServerD1();
	if (!db) throw error(503, m.auth_invite_unavailable());
	return db as MembersBatchDb;
}

function authDb(): D1Database {
	if (!env.AUTH_DB) throw error(503, m.auth_invite_unavailable());
	return env.AUTH_DB;
}

function workerEnv(): Record<string, unknown> {
	return env as unknown as Record<string, unknown>;
}

function sessionUser(locals: App.Locals): { id: string; email: string; twoFactor: boolean; locale: unknown } | null {
	const user = locals.user as { id?: unknown; email?: unknown; twoFactorEnabled?: unknown; locale?: unknown } | undefined;
	if (typeof user?.id !== 'string' || typeof user.email !== 'string') return null;
	return { id: user.id, email: user.email.toLowerCase(), twoFactor: user.twoFactorEnabled === true, locale: user.locale };
}

function adminHref(siteId: string): string {
	return isSiteInstance() ? '/admin' : `/app/sites/${siteId}`;
}

async function loadTransfer(token: string) {
	const transfer = await findTransferByToken(contentDb(), token);
	const site = transfer ? await getServerDb().getSite(transfer.siteId) : null;
	return transfer && site ? { transfer, site } : null;
}

export const load: PageServerLoad = async ({ params, locals, setHeaders }) => {
	// Le jeton est dans l'adresse : ni cache partagé ni copie dans l'historique du navigateur.
	setHeaders({ 'cache-control': 'no-store' });
	const found = await loadTransfer(params.token);
	if (!found) return { state: 'invalid' as const };
	const { transfer, site } = found;
	const details = { siteName: site.name, email: transfer.toEmail };
	const user = sessionUser(locals);
	const exists = await authDb().prepare('SELECT 1 FROM user WHERE lower(email) = ?').bind(transfer.toEmail).first();
	if (!exists) return { state: 'create' as const, ...details };
	const next = `/super-admin/${params.token}`;
	if (!user || user.email !== transfer.toEmail) {
		return {
			state: 'login' as const,
			...details,
			wrongAccount: user !== null,
			loginHref: `${isSiteInstance() ? '/admin/login' : '/admin'}?email=${encodeURIComponent(transfer.toEmail)}&next=${encodeURIComponent(next)}`
		};
	}
	if (!user.twoFactor) return { state: 'twofa' as const, ...details, setupHref: `/admin/2fa-setup?next=${encodeURIComponent(next)}` };
	return { state: 'confirm' as const, ...details };
};

async function signedInSuccessor(event: RequestEvent) {
	const found = await loadTransfer(event.params.token);
	if (!found) return { refused: fail(400, { message: m.sa_err_none() }) };
	const user = sessionUser(event.locals);
	if (!user || user.email !== found.transfer.toEmail) {
		return { refused: fail(403, { message: m.sa_err_wrong_account({ email: found.transfer.toEmail }) }) };
	}
	if (!user.twoFactor) return { refused: fail(403, { message: m.sa_page_twofa() }) };
	return { ...found, user };
}

export const actions: Actions = {
	/** Compte créé avec l'adresse désignée ; la connexion se fait ensuite, double authentification comprise. */
	create: async ({ params, request, url }) => {
		const found = await loadTransfer(params.token);
		if (!found) return fail(400, { message: m.sa_err_none() });
		const form = await request.formData();
		const name = String(form.get('name') ?? '').trim();
		const password = String(form.get('password') ?? '');
		if (!name || name.length > 80) return fail(400, { message: m.auth_name_required({ max: 80 }) });
		const weak = newPasswordError(password);
		if (weak) return fail(400, { message: weak });
		if (password !== String(form.get('confirm') ?? '')) return fail(400, { message: m.auth_passwords_mismatch() });

		const auth = getAuth(url.origin);
		if (!auth) throw error(503, m.auth_unavailable());
		try {
			const created = await auth.api.signUpEmail({
				body: { name, email: found.transfer.toEmail, password },
				headers: new Headers({ [INVITATION_HEADER]: params.token })
			});
			// Pas de session ouverte d'office : la connexion passe par la page habituelle.
			if (created.token) await authDb().prepare('DELETE FROM session WHERE token = ?').bind(created.token).run();
		} catch (err) {
			if (err instanceof APIError) {
				const code = err.body?.code;
				const exists = code === 'USER_ALREADY_EXISTS' || code === 'USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL';
				return fail(400, { message: exists ? m.auth_invite_account_exists() : m.auth_invite_create_failed() });
			}
			throw err;
		}
		return { created: true };
	},

	sendCode: async (event) => {
		const found = await signedInSuccessor(event);
		if ('refused' in found) return found.refused;
		try {
			const code = await issueSuccessorCode(contentDb(), found.transfer.id);
			await sendSuperAdminCodeEmail({
				to: found.user.email,
				siteName: found.site.name,
				origin: event.url.origin,
				code,
				minutes: TRANSFER_CODE_MINUTES,
				locale: found.user.locale,
				env: workerEnv()
			});
		} catch (err) {
			if (err instanceof TransferError) return fail(400, { message: err.message });
			return fail(502, { message: m.sa_err_email({ detail: err instanceof Error ? err.message : String(err) }) });
		}
		return { codeSent: found.user.email };
	},

	finalize: async (event) => {
		const found = await signedInSuccessor(event);
		if ('refused' in found) return found.refused;
		const form = await event.request.formData();
		const db = contentDb();
		let transfer;
		try {
			const actor = { userId: found.user.id, email: found.user.email, twoFactor: found.user.twoFactor, context: requestContext(event) };
			await verifySessionTotp(event.url.origin, event.request.headers, form.get('totp'), actor);
			transfer = await finalizeTransfer(db, event.params.token, { userId: found.user.id, email: found.user.email }, form.get('code'));
		} catch (err) {
			if (err instanceof TransferError || err instanceof StepUpError) return fail(400, { message: err.message, codeSent: found.user.email });
			throw err;
		}

		const journal = securityDb();
		if (journal) {
			await recordSecurityEvent(journal, {
				kind: 'site_ownership_transferred',
				context: requestContext(event),
				siteId: found.site.id,
				userId: found.user.id,
				email: found.user.email,
				detail: { from: transfer.fromUserId, to: found.user.id, keepPrevious: transfer.keepPrevious }
			});
		}
		const previous = await authDb()
			.prepare('SELECT email, locale FROM user WHERE id = ?')
			.bind(transfer.fromUserId)
			.first<{ email: string; locale: string | null }>();
		const base = { siteName: found.site.name, origin: event.url.origin, successorEmail: found.user.email, env: workerEnv() };
		const notices = [sendSuperAdminDoneEmail({ ...base, to: found.user.email, locale: found.user.locale })];
		if (previous) {
			notices.push(
				sendSuperAdminDoneEmail({ ...base, to: previous.email, previous: transfer.keepPrevious ? 'kept' : 'removed', locale: previous.locale })
			);
		}
		for (const outcome of await Promise.allSettled(notices)) {
			if (outcome.status === 'rejected') console.error('[super-admin] confirmation non envoyée', outcome.reason);
		}
		return { done: true, siteName: found.site.name, adminHref: adminHref(found.site.id) };
	}
};
