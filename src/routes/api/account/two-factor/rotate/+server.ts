/**
 * LIGHTFRAME — Rotation atomique du jeton TOTP depuis le profil du compte connecté.
 *
 * Étape 1 (`action: 'start'`) : revérifie le mot de passe (avec verrouillage contre les rafales),
 * prépare un nouveau secret chiffré dans `verification` et renvoie son URI + clé Base32 manuelle.
 * L'ancien jeton reste actif tant que la nouvelle application n'a pas prouvé qu'elle fonctionne.
 *
 * Étape 2 (`action: 'confirm'`) : vérifie un code à 6 chiffres du nouveau jeton, puis remplace
 * atomiquement `twoFactor.secret`.
 */
import { env } from 'cloudflare:workers';
import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { m } from '#lib/paraglide/messages.js';
import { recordSecurityEvent, requestContext, securityDb } from '#lib/server/security/events.js';
import { StepUpError, verifySessionPassword } from '#lib/server/step-up.js';
import { confirmTotpRotation, startTotpRotation } from '#lib/server/totp-rotation.js';

type SessionUser = { id?: unknown; email?: unknown; twoFactorEnabled?: boolean | null };

export const POST: RequestHandler = async (event) => {
	const user = event.locals.user as SessionUser | undefined;
	if (!user || typeof user.id !== 'string' || typeof user.email !== 'string') error(401);

	const authDb = env.AUTH_DB;
	const secretKey = env.BETTER_AUTH_SECRET;
	if (!authDb || typeof secretKey !== 'string' || secretKey.length < 32) {
		return json({ message: m.auth_unavailable() }, { status: 503 });
	}

	const body = (await event.request.json().catch(() => null)) as
		| { action?: unknown; password?: unknown; code?: unknown }
		| null;
	const action = body?.action;

	if (action === 'start') {
		const actor = {
			userId: user.id,
			email: user.email,
			twoFactor: user.twoFactorEnabled === true,
			context: requestContext(event)
		};
		try {
			await verifySessionPassword(event.url.origin, event.request.headers, body?.password, actor);
		} catch (err) {
			if (err instanceof StepUpError) return json({ message: err.message }, { status: 400 });
			throw err;
		}
		const { totpURI, manualSecret } = await startTotpRotation(authDb, secretKey, user.id, user.email);
		return json({ totpURI, manualSecret });
	}

	if (action === 'confirm') {
		const rawCode = typeof body?.code === 'string' ? body.code : '';
		const outcome = await confirmTotpRotation(authDb, secretKey, user.id, rawCode);
		if (outcome === 'expired') {
			return json({ message: m.profile_2fa_rotate_expired() }, { status: 400 });
		}
		if (outcome === 'invalid_code') {
			return json({ message: m.sa_err_totp() }, { status: 400 });
		}
		const journal = securityDb();
		if (journal) {
			await recordSecurityEvent(journal, {
				kind: 'twofa_enabled',
				context: requestContext(event),
				userId: user.id,
				email: user.email,
				detail: { rotated: true }
			}).catch((err) => console.error('[2fa-rotate] journal non écrit', err));
		}
		return json({ ok: true });
	}

	return json({ message: m.auth_err_generic() }, { status: 400 });
};
