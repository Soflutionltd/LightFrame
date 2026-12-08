/**
 * LIGHTFRAME — Réglages > E-mails : compte Resend connecté et serveur SMTP de l'instance
 * (propriétaire, instance à site unique).
 */
import { env } from 'cloudflare:workers';
import { error, fail, redirect } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { getServerD1 } from '#lib/db/server.js';
import { requireSiteAccess } from '#lib/server/site-access.js';
import { isSiteInstance } from '#lib/server/site-loader.js';
import { parseSmtp, readSmtp, removeSmtp, saveSmtp, type SmtpError } from '#lib/server/smtp.js';
import { sendTestEmail } from '#lib/server/email.js';
import { disconnect as disconnectResend, readConnection, refreshDomain, ResendConnectError, startConnect } from '#lib/server/resend-connect.js';
import { sendingDomain, setupSiteDomain } from '#lib/server/resend-site.js';
import { m } from '#lib/paraglide/messages.js';

const ERRORS: Record<SmtpError, () => string> = {
	host: m.smtp_err_host,
	port: m.smtp_err_port,
	port25: m.smtp_err_port25,
	security: m.common_invalid_request,
	username: m.smtp_err_username,
	from: m.smtp_err_from,
	password: m.smtp_err_password
};

/** Le serveur SMTP vaut pour toute l'instance : seul le propriétaire d'une instance à site unique le règle. */
async function guard(event: { params: { siteId: string }; locals: App.Locals }) {
	if (!isSiteInstance()) throw error(404, 'Page introuvable');
	const access = await requireSiteAccess(event, event.params.siteId, 'owner');
	const db = getServerD1();
	if (!db) throw error(503, m.common_db_unavailable());
	return { ...access, db };
}

function instanceSecret(): string {
	const secret = env.BETTER_AUTH_SECRET;
	if (typeof secret !== 'string' || secret.length < 32) throw error(500, m.smtp_err_secret());
	return secret;
}

export const load: PageServerLoad = async (event) => {
	const { db } = await guard(event);
	const connection = await readConnection(db);
	return {
		smtp: await readSmtp(db),
		resend: typeof env.RESEND_API_KEY === 'string' && env.RESEND_API_KEY.length > 0,
		connection,
		// Domaine qui sera déclaré chez Resend, montré avant de connecter.
		plannedDomain: connection?.domain ? null : await sendingDomain(db, event.params.siteId, event.url.hostname)
	};
};

/** Erreur de Resend rendue au formulaire, toute autre relancée. */
function resendFailure(err: unknown) {
	if (err instanceof ResendConnectError) return fail(err.code === 'revoked' ? 409 : 502, { message: err.message });
	throw err;
}

export const actions: Actions = {
	/** Envoie le propriétaire chez Resend pour autoriser le site (formulaire classique : redirection externe). */
	resendConnect: async (event) => {
		const { db, userId } = await guard(event);
		instanceSecret();
		const url = await startConnect(db, { origin: event.url.origin, siteId: event.params.siteId, userId });
		throw redirect(303, url, { external: ['https://api.resend.com'] });
	},

	/** Relit le domaine chez Resend, ou le déclare s'il ne l'est pas encore. */
	resendCheck: async (event) => {
		const { db } = await guard(event);
		const secret = instanceSecret();
		try {
			const connection = await readConnection(db);
			if (!connection?.domain) {
				const next = await setupSiteDomain(db, secret, event.params.siteId, event.url.hostname);
				if (!next) return fail(400, { message: m.resend_err_no_domain() });
			} else {
				await refreshDomain(db, secret);
			}
		} catch (err) {
			return resendFailure(err);
		}
		return { checked: true };
	},

	resendDisconnect: async (event) => {
		const { db } = await guard(event);
		await disconnectResend(db, instanceSecret());
		return { disconnected: true };
	},

	save: async (event) => {
		const { db } = await guard(event);
		const form = Object.fromEntries(await event.request.formData());
		const parsed = parseSmtp(form);
		if ('error' in parsed) return fail(400, { message: ERRORS[parsed.error]() });
		const current = await readSmtp(db);
		if (!parsed.password && !current?.hasPassword) return fail(400, { message: m.smtp_err_password() });
		await saveSmtp(db, parsed.settings, parsed.password, instanceSecret());
		return { saved: true };
	},

	remove: async (event) => {
		const { db } = await guard(event);
		await removeSmtp(db);
		return { removed: true };
	},

	test: async (event) => {
		await guard(event);
		const user = event.locals.user as { email?: unknown; locale?: unknown } | undefined;
		const to = typeof user?.email === 'string' ? user.email : '';
		if (!to) return fail(400, { message: m.common_invalid_request() });
		try {
			await sendTestEmail({ to, locale: user?.locale, env: env as unknown as Record<string, unknown> });
		} catch (err) {
			return fail(502, { message: err instanceof Error ? err.message : m.smtp_test_failed() });
		}
		return { tested: to };
	}
};
