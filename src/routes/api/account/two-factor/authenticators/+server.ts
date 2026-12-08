/**
 * LIGHTFRAME — Gestion des applications d'authentification TOTP nommées du compte connecté.
 *
 * GET  : liste les applications actives (nom, dates — jamais de secret).
 * POST :
 *   - `action: 'start'`        : prépare un nouveau secret en attente (15 min) et renvoie immédiatement QR/clé manuelle.
 *   - `action: 'confirm'`      : valide le nom + un code à 6 chiffres et active la nouvelle application.
 *   - `action: 'remove'`       : vérifie le mot de passe et supprime une application (refusé si c'est la dernière).
 *   - `action: 'rename'`       : renomme une application existante.
 *   - `action: 'name-initial'` : enregistre le nom choisi lors de la première activation (`/admin/2fa-setup`).
 */
import { env } from 'cloudflare:workers';
import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { m } from '#lib/paraglide/messages.js';
import { recordSecurityEvent, requestContext, securityDb } from '#lib/server/security/events.js';
import { StepUpError, verifySessionPassword } from '#lib/server/step-up.js';
import {
	confirmAddAuthenticator,
	listTotpAuthenticators,
	MAX_TOTP_AUTHENTICATORS,
	nameInitialAuthenticator,
	removeTotpAuthenticator,
	renameTotpAuthenticator,
	startAddAuthenticator
} from '#lib/server/totp-authenticators.js';

type SessionUser = { id?: unknown; email?: unknown; twoFactorEnabled?: boolean | null };

function requireSessionUser(locals: App.Locals): { id: string; email: string; twoFactorEnabled: boolean } {
	const user = locals.user as SessionUser | undefined;
	if (!user || typeof user.id !== 'string' || typeof user.email !== 'string') error(401);
	return { id: user.id, email: user.email, twoFactorEnabled: user.twoFactorEnabled === true };
}

export const GET: RequestHandler = async (event) => {
	const user = requireSessionUser(event.locals);
	const authDb = env.AUTH_DB;
	if (!authDb) return json({ message: m.auth_unavailable() }, { status: 503 });
	const authenticators = await listTotpAuthenticators(authDb, user.id);
	return json({ authenticators });
};

export const POST: RequestHandler = async (event) => {
	const user = requireSessionUser(event.locals);
	const authDb = env.AUTH_DB;
	const secretKey = env.BETTER_AUTH_SECRET;
	if (!authDb || typeof secretKey !== 'string' || secretKey.length < 32) {
		return json({ message: m.auth_unavailable() }, { status: 503 });
	}

	const body = (await event.request.json().catch(() => null)) as
		| { action?: unknown; password?: unknown; name?: unknown; code?: unknown; id?: unknown }
		| null;
	const action = body?.action;

	const actor = {
		userId: user.id,
		email: user.email,
		twoFactor: user.twoFactorEnabled,
		context: requestContext(event)
	};

	if (action === 'start') {
		const started = await startAddAuthenticator(authDb, secretKey, user.id, user.email, body?.name);
		if (started.status === 'limit_reached') {
			return json({ message: m.profile_2fa_err_limit({ max: MAX_TOTP_AUTHENTICATORS }) }, { status: 400 });
		}
		return json({ totpURI: started.totpURI, manualSecret: started.manualSecret, name: started.name });
	}

	if (action === 'confirm') {
		const rawCode = typeof body?.code === 'string' ? body.code : '';
		const outcome = await confirmAddAuthenticator(authDb, secretKey, user.id, rawCode, body?.name);
		if (outcome.status === 'expired') {
			return json({ message: m.profile_2fa_add_expired() }, { status: 400 });
		}
		if (outcome.status === 'invalid_name') {
			return json({ message: m.profile_2fa_err_name_required() }, { status: 400 });
		}
		if (outcome.status === 'invalid_code') {
			return json({ message: m.sa_err_totp() }, { status: 400 });
		}
		if (outcome.status === 'limit_reached') {
			return json({ message: m.profile_2fa_err_limit({ max: MAX_TOTP_AUTHENTICATORS }) }, { status: 400 });
		}
		const journal = securityDb();
		if (journal) {
			await recordSecurityEvent(journal, {
				kind: 'twofa_enabled',
				context: requestContext(event),
				userId: user.id,
				email: user.email,
				detail: { addedAuthenticator: outcome.authenticator.name }
			}).catch((err) => console.error('[2fa-authenticators] journal non écrit', err));
		}
		const authenticators = await listTotpAuthenticators(authDb, user.id);
		return json({ ok: true, authenticator: outcome.authenticator, authenticators });
	}

	if (action === 'remove') {
		const id = typeof body?.id === 'string' ? body.id : '';
		if (!id) return json({ message: m.auth_err_generic() }, { status: 400 });
		try {
			await verifySessionPassword(event.url.origin, event.request.headers, body?.password, actor);
		} catch (err) {
			if (err instanceof StepUpError) return json({ message: err.message }, { status: 400 });
			throw err;
		}
		const outcome = await removeTotpAuthenticator(authDb, user.id, id);
		if (outcome === 'last_authenticator') {
			return json({ message: m.profile_2fa_err_last_app() }, { status: 400 });
		}
		if (outcome === 'not_found') {
			return json({ message: m.auth_err_generic() }, { status: 404 });
		}
		const authenticators = await listTotpAuthenticators(authDb, user.id);
		return json({ ok: true, authenticators });
	}

	if (action === 'rename') {
		const id = typeof body?.id === 'string' ? body.id : '';
		if (!id) return json({ message: m.auth_err_generic() }, { status: 400 });
		const outcome = await renameTotpAuthenticator(authDb, user.id, id, body?.name);
		if (outcome === 'invalid_name') {
			return json({ message: m.profile_2fa_err_name_required() }, { status: 400 });
		}
		if (outcome === 'not_found') {
			return json({ message: m.auth_err_generic() }, { status: 404 });
		}
		const authenticators = await listTotpAuthenticators(authDb, user.id);
		return json({ ok: true, authenticators });
	}

	if (action === 'name-initial') {
		const authenticator = await nameInitialAuthenticator(authDb, user.id, body?.name);
		return json({ ok: true, authenticator });
	}

	return json({ message: m.auth_err_generic() }, { status: 400 });
};
