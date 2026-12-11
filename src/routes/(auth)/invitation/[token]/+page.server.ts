/**
 * LIGHTFRAME — Accepter une invitation à rejoindre un site.
 *
 * Sans compte : la personne crée le sien (l'adresse est celle de l'invitation, non modifiable),
 * puis se connecte. Avec un compte : connectée à cette adresse, elle rejoint le site d'un clic.
 */
import { env } from 'cloudflare:workers';
import { error, fail, redirect } from '@sveltejs/kit';
import { APIError } from 'better-auth/api';
import type { Actions, PageServerLoad } from './$types';
import { getServerD1, getServerDb } from '#lib/db/server.js';
import { getAuth } from '#lib/server/auth-instance.js';
import { INVITATION_HEADER } from '#lib/auth.js';
import { isSiteInstance } from '#lib/server/site-loader.js';
import { isEmailConfigured } from '#lib/server/email.js';
import { MemberError, acceptInvitation, findInvitation } from '#lib/server/site-members.js';
import { SITE_ROLE_LABELS } from '#lib/utils/site-roles.js';
import { m } from '#lib/paraglide/messages.js';
import { authErrorText } from '#lib/utils/auth-errors.js';
import { newPasswordError } from '#lib/utils/password-limits.js';
import { MAX_USERNAME, MIN_USERNAME, validateUserIdentity } from '#lib/utils/user-identity.js';

/** Better Auth répond en anglais ; seul le refus de notre garde d'inscription (FORBIDDEN) est déjà traduit. */
function signUpErrorMessage(err: APIError): string {
	const code = err.body?.code;
	if (code === 'USER_ALREADY_EXISTS' || code === 'USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL') return m.auth_invite_account_exists();
	if (code === 'USERNAME_IS_ALREADY_TAKEN' || code === 'DISPLAY_USERNAME_IS_ALREADY_TAKEN') return m.auth_err_username_taken();
	if (
		code === 'USERNAME_TOO_SHORT' ||
		code === 'USERNAME_TOO_LONG' ||
		code === 'INVALID_USERNAME' ||
		code === 'INVALID_DISPLAY_USERNAME'
	) {
		return m.auth_err_username_invalid({ min: MIN_USERNAME, max: MAX_USERNAME });
	}
	if (err.status === 'FORBIDDEN' && err.message) return err.message;
	return m.auth_invite_create_failed();
}

function databases() {
	const content = getServerD1();
	const auth = env.AUTH_DB;
	if (!content || !auth) throw error(503, m.auth_invite_unavailable());
	return { content, auth };
}

function loginPath(): string {
	return isSiteInstance() ? '/admin/login' : '/admin';
}

function workerEnv(): Record<string, unknown> {
	return env as unknown as Record<string, unknown>;
}

function sessionEmail(locals: App.Locals): string | null {
	const email = (locals.user as { email?: unknown } | undefined)?.email;
	return typeof email === 'string' ? email.toLowerCase() : null;
}

async function findAccountByEmail(
	authDb: D1Database,
	email: string
): Promise<{ id: string; emailVerified: boolean; username: string | null } | null> {
	try {
		const row = await authDb
			.prepare('SELECT id, emailVerified, displayUsername, username FROM user WHERE lower(email) = ? LIMIT 1')
			.bind(email)
			.first<{ id: string; emailVerified: number | null; displayUsername?: string | null; username?: string | null }>();
		if (!row) return null;
		return {
			id: row.id,
			emailVerified: row.emailVerified === 1,
			username: row.displayUsername?.trim() || row.username?.trim() || null
		};
	} catch {
		const row = await authDb
			.prepare('SELECT id, emailVerified FROM user WHERE lower(email) = ? LIMIT 1')
			.bind(email)
			.first<{ id: string; emailVerified: number | null }>();
		if (!row) return null;
		return { id: row.id, emailVerified: row.emailVerified === 1, username: null };
	}
}

export const load: PageServerLoad = async ({ params, locals }) => {
	const dbs = databases();
	const invitation = await findInvitation(dbs.content, params.token);
	const site = invitation ? await getServerDb().getSite(invitation.siteId) : null;
	if (!invitation || !site) return { state: 'invalid' as const };

	const details = { siteName: site.name, email: invitation.email, roleLabel: SITE_ROLE_LABELS[invitation.role] };
	const account = await findAccountByEmail(dbs.auth, invitation.email);
	if (!account) return { state: 'create' as const, ...details };
	if (!account.emailVerified) return { state: 'verify' as const, ...details, username: account.username };
	if (sessionEmail(locals) === invitation.email) return { state: 'join' as const, ...details };
	const loginQuery = account.username
		? `username=${encodeURIComponent(account.username)}`
		: `email=${encodeURIComponent(invitation.email)}`;
	return { state: 'login' as const, ...details, loginHref: `${loginPath()}?${loginQuery}` };
};

export const actions: Actions = {
	create: async ({ params, request, url }) => {
		const { content: db, auth: authDb } = databases();
		const invitation = await findInvitation(db, params.token);
		if (!invitation) return fail(400, { message: m.auth_invite_expired() });

		const form = await request.formData();
		const identity = validateUserIdentity({
			username: form.get('username'),
			firstName: form.get('firstName'),
			lastName: form.get('lastName')
		});
		if (!identity.ok) return fail(400, { message: identity.message });
		const password = String(form.get('password') ?? '');
		const weak = newPasswordError(password);
		if (weak) return fail(400, { message: weak });
		if (password !== String(form.get('confirm') ?? '')) {
			return fail(400, { message: m.auth_passwords_mismatch() });
		}

		const auth = getAuth(url.origin);
		if (!auth) throw error(503, m.auth_unavailable());
		let userId: string;
		try {
			const created = await auth.api.signUpEmail({
				body: {
					name: identity.value.fullName,
					email: invitation.email,
					password,
					username: identity.value.username,
					displayUsername: identity.value.displayUsername,
					first_name: identity.value.firstName,
					last_name: identity.value.lastName
				},
				headers: new Headers({ [INVITATION_HEADER]: params.token })
			});
			userId = created.user.id;
			// La connexion se fait ensuite sur la page habituelle (double authentification comprise).
			if (created.token) await authDb.prepare('DELETE FROM session WHERE token = ?').bind(created.token).run();
		} catch (err) {
			if (err instanceof APIError) return fail(400, { message: signUpErrorMessage(err) });
			throw err;
		}

		if (await isEmailConfigured(workerEnv())) {
			return { verifyEmail: true, username: identity.value.displayUsername };
		}

		try {
			await acceptInvitation(db, invitation, userId);
		} catch (err) {
			if (err instanceof MemberError) return fail(400, { message: err.message });
			throw err;
		}
		throw redirect(303, `${loginPath()}?invited=1&username=${encodeURIComponent(identity.value.displayUsername)}`);
	},

	verifyEmail: async ({ params, request, url }) => {
		const { content: db, auth: authDb } = databases();
		const invitation = await findInvitation(db, params.token);
		if (!invitation) return fail(400, { message: m.auth_invite_expired() });

		const form = await request.formData();
		const code = String(form.get('code') ?? '').replace(/\s+/g, '');
		if (!/^\d{6}$/.test(code)) return fail(400, { message: m.auth_err_code_invalid() });

		const auth = getAuth(url.origin);
		if (!auth) throw error(503, m.auth_unavailable());
		let userId: string;
		try {
			const verified = await auth.api.verifyEmailOTP({
				body: { email: invitation.email, otp: code }
			});
			userId = verified.user.id;
		} catch (err) {
			if (err instanceof APIError) {
				return fail(400, {
					message: authErrorText({ code: err.body?.code, message: err.message, status: err.statusCode })
				});
			}
			throw err;
		}

		try {
			await acceptInvitation(db, invitation, userId);
		} catch (err) {
			if (err instanceof MemberError) return fail(400, { message: err.message });
			throw err;
		}
		const account = await findAccountByEmail(authDb, invitation.email);
		const loginQuery = account?.username
			? `username=${encodeURIComponent(account.username)}`
			: `email=${encodeURIComponent(invitation.email)}`;
		throw redirect(303, `${loginPath()}?invited=1&${loginQuery}`);
	},

	resendCode: async ({ params, url }) => {
		const { content: db } = databases();
		const invitation = await findInvitation(db, params.token);
		if (!invitation) return fail(400, { message: m.auth_invite_expired() });

		const auth = getAuth(url.origin);
		if (!auth) throw error(503, m.auth_unavailable());
		try {
			await auth.api.sendVerificationOTP({
				body: { email: invitation.email, type: 'email-verification' }
			});
		} catch (err) {
			if (err instanceof APIError) {
				return fail(400, {
					message: authErrorText({ code: err.body?.code, message: err.message, status: err.statusCode })
				});
			}
			throw err;
		}
		return { codeResent: true };
	},

	join: async ({ params, locals }) => {
		const db = databases().content;
		const invitation = await findInvitation(db, params.token);
		if (!invitation) return fail(400, { message: m.auth_invite_expired() });
		const userId = (locals.user as { id?: unknown } | undefined)?.id;
		if (typeof userId !== 'string' || sessionEmail(locals) !== invitation.email) {
			return fail(403, { message: m.auth_invite_wrong_account({ email: invitation.email }) });
		}
		try {
			await acceptInvitation(db, invitation, userId);
		} catch (err) {
			if (err instanceof MemberError) return fail(400, { message: err.message });
			throw err;
		}
		throw redirect(303, isSiteInstance() ? '/admin' : `/app/sites/${invitation.siteId}`);
	}
};
