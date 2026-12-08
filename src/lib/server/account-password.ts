/**
 * LIGHTFRAME — Changement du mot de passe depuis le profil (action `?/password`).
 *
 * Le mot de passe actuel est vérifié par la revérification de `step-up.ts` : appelé depuis le serveur,
 * Better Auth échappe à son limiteur HTTP, donc chaque essai est réservé au journal de sécurité et un
 * mauvais mot de passe compte dans le verrouillage du compte (`isLoginLocked`, 10 échecs en 15 minutes).
 * Better Auth change ensuite le mot de passe, ferme toutes les sessions du compte et en ouvre une
 * nouvelle pour cet appareil : son cookie est recopié dans la réponse. Un e-mail prévient le titulaire.
 */
import { error, fail, type RequestEvent } from '@sveltejs/kit';
import { APIError } from 'better-auth/api';
import { parseSetCookieHeader, toCookieOptions } from 'better-auth/cookies';
import { env, waitUntil } from 'cloudflare:workers';
import { getAuth } from '#lib/server/auth-instance.js';
import { sendPasswordChangedEmail } from '#lib/server/email.js';
import { recordSecurityEvent, requestContext, securityDb } from '#lib/server/security/events.js';
import { StepUpError, verifySessionPassword } from '#lib/server/step-up.js';
import { m } from '#lib/paraglide/messages.js';
import { MAX_PASSWORD, newPasswordError } from '#lib/utils/password-limits.js';

type SessionUser = { id?: unknown; email?: unknown; twoFactorEnabled?: boolean | null; locale?: unknown };

/** Erreur du formulaire : jamais de mot de passe renvoyé à la page. */
function passwordFailure(status: number, message: string) {
	return fail(status, { passwordError: message });
}

/**
 * Refus avant tout appel à l'authentification, sinon null. Le mot de passe actuel n'est pas vérifié
 * ici : seulement sa présence.
 */
export function checkPasswordForm(current: string, next: string, confirm: string): string | null {
	if (!current || current.length > MAX_PASSWORD) return m.sa_err_password();
	const weak = newPasswordError(next);
	if (weak) return weak;
	if (next !== confirm) return m.auth_passwords_mismatch();
	if (next === current) return m.profile_password_err_same();
	return null;
}

/** Recopie dans la réponse les cookies que Better Auth a posés (nouvelle session de cet appareil). */
function forwardAuthCookies(event: RequestEvent, headers: Headers) {
	const setCookie = headers.get('set-cookie');
	if (!setCookie) return;
	for (const [name, attributes] of parseSetCookieHeader(setCookie)) {
		const options = toCookieOptions(attributes);
		event.cookies.set(name, attributes.value, { ...options, path: options.path ?? '/' });
	}
}

export async function changeAccountPassword(event: RequestEvent) {
	const user = event.locals.user as SessionUser | undefined;
	if (!user || typeof user.id !== 'string' || typeof user.email !== 'string') error(401);

	const form = await event.request.formData();
	const current = String(form.get('currentPassword') ?? '');
	const next = String(form.get('newPassword') ?? '');
	const confirm = String(form.get('confirmPassword') ?? '');
	const invalid = checkPasswordForm(current, next, confirm);
	if (invalid) return passwordFailure(400, invalid);

	const auth = getAuth(event.url.origin);
	const db = securityDb();
	if (!auth || !db) return passwordFailure(503, m.auth_unavailable());

	const context = requestContext(event);
	const actor = { userId: user.id, email: user.email, twoFactor: user.twoFactorEnabled === true, context };
	try {
		await verifySessionPassword(event.url.origin, event.request.headers, current, actor);
	} catch (err) {
		if (err instanceof StepUpError) return passwordFailure(400, err.message);
		throw err;
	}

	let headers: Headers;
	try {
		({ headers } = await auth.api.changePassword({
			body: { currentPassword: current, newPassword: next, revokeOtherSessions: true },
			headers: event.request.headers,
			returnHeaders: true
		}));
	} catch (err) {
		if (err instanceof APIError) return passwordFailure(400, m.profile_password_err_failed());
		throw err;
	}
	forwardAuthCookies(event, headers);

	await recordSecurityEvent(db, { kind: 'password_changed', context, userId: user.id, email: user.email });
	// Le mot de passe est déjà changé : un échec d'envoi ne doit pas faire croire l'inverse.
	waitUntil(
		sendPasswordChangedEmail({
			to: user.email,
			locale: user.locale,
			env: env as unknown as Record<string, unknown>,
			fromProfile: true
		}).catch((err) =>
			console.error('[account-password] confirmation non envoyée', err)
		)
	);
	return { passwordChanged: true };
}
