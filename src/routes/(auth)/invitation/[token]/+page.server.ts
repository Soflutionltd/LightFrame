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
import { MemberError, acceptInvitation, findInvitation } from '#lib/server/site-members.js';
import { SITE_ROLE_LABELS } from '#lib/utils/site-roles.js';
import { m } from '#lib/paraglide/messages.js';

const MIN_PASSWORD = 8;
const MAX_PASSWORD = 128;

/** Better Auth répond en anglais ; seul le refus de notre garde d'inscription (FORBIDDEN) est déjà traduit. */
function signUpErrorMessage(err: APIError): string {
	const code = err.body?.code;
	if (code === 'USER_ALREADY_EXISTS' || code === 'USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL') return m.auth_invite_account_exists();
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

function sessionEmail(locals: App.Locals): string | null {
	const email = (locals.user as { email?: unknown } | undefined)?.email;
	return typeof email === 'string' ? email.toLowerCase() : null;
}

async function accountExists(authDb: D1Database, email: string): Promise<boolean> {
	return Boolean(await authDb.prepare('SELECT 1 FROM user WHERE lower(email) = ?').bind(email).first());
}

export const load: PageServerLoad = async ({ params, locals }) => {
	const dbs = databases();
	const invitation = await findInvitation(dbs.content, params.token);
	const site = invitation ? await getServerDb().getSite(invitation.siteId) : null;
	if (!invitation || !site) return { state: 'invalid' as const };

	const details = { siteName: site.name, email: invitation.email, roleLabel: SITE_ROLE_LABELS[invitation.role] };
	if (!(await accountExists(dbs.auth, invitation.email))) return { state: 'create' as const, ...details };
	if (sessionEmail(locals) === invitation.email) return { state: 'join' as const, ...details };
	return { state: 'login' as const, ...details, loginHref: `${loginPath()}?email=${encodeURIComponent(invitation.email)}` };
};

export const actions: Actions = {
	create: async ({ params, request, url }) => {
		const { content: db, auth: authDb } = databases();
		const invitation = await findInvitation(db, params.token);
		if (!invitation) return fail(400, { message: m.auth_invite_expired() });

		const form = await request.formData();
		const name = String(form.get('name') ?? '').trim();
		const password = String(form.get('password') ?? '');
		if (!name || name.length > 80) return fail(400, { message: m.auth_name_required({ max: 80 }) });
		if (password.length < MIN_PASSWORD || password.length > MAX_PASSWORD) {
			return fail(400, { message: m.auth_err_password_length({ min: MIN_PASSWORD, max: MAX_PASSWORD }) });
		}
		if (password !== String(form.get('confirm') ?? '')) {
			return fail(400, { message: m.auth_passwords_mismatch() });
		}

		const auth = getAuth(url.origin);
		if (!auth) throw error(503, m.auth_unavailable());
		let userId: string;
		try {
			const created = await auth.api.signUpEmail({
				body: { name, email: invitation.email, password },
				headers: new Headers({ [INVITATION_HEADER]: params.token })
			});
			userId = created.user.id;
			// La connexion se fait ensuite sur la page habituelle (double authentification comprise).
			if (created.token) await authDb.prepare('DELETE FROM session WHERE token = ?').bind(created.token).run();
		} catch (err) {
			if (err instanceof APIError) return fail(400, { message: signUpErrorMessage(err) });
			throw err;
		}

		try {
			await acceptInvitation(db, invitation, userId);
		} catch (err) {
			if (err instanceof MemberError) return fail(400, { message: err.message });
			throw err;
		}
		throw redirect(303, `${loginPath()}?invited=1&email=${encodeURIComponent(invitation.email)}`);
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
