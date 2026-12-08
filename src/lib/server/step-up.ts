/**
 * LIGHTFRAME — Revérification de l'identité avant une action critique (transfert du super administrateur).
 *
 * Mot de passe et code de double authentification sont redemandés, même si la session est ouverte
 * et l'appareil enregistré comme de confiance. Better Auth les vérifie pour la session de la requête.
 *
 * Appelés depuis le serveur, `auth.api.*` échappent au limiteur HTTP de Better Auth. Chaque essai est
 * donc réservé avant la vérification : un échec est inscrit au journal de sécurité, sous condition
 * atomique qu'il en reste moins de `LOCK_FAILURES` dans la fenêtre, puis retiré si l'essai réussit.
 * Une rafale parallèle ne dépasse pas le plafond, et ces échecs bloquent aussi la connexion du compte
 * (`isLoginLocked`). Une session volée ne peut pas deviner en boucle.
 */
import { APIError } from 'better-auth/api';
import { getAuth } from '#lib/server/auth-instance.js';
import { LOCK_FAILURES, LOCK_MINUTES, securityDb, type RequestContext } from '#lib/server/security/events.js';
import { SECURITY_EVENTS } from '#lib/types/security.js';
import { m } from '#lib/paraglide/messages.js';

export class StepUpError extends Error {}

/** Compte de la session qui se revérifie. */
export type StepUpActor = { userId: string; email: string; twoFactor: boolean; context: RequestContext };

type FailureKind = 'login_failed' | 'twofa_failed';

/**
 * Réserve un essai : l'échec est inscrit d'avance, seulement s'il reste de la place sous le plafond.
 * Rend l'identifiant de l'événement, à retirer si l'essai réussit.
 */
async function reserveAttempt(actor: StepUpActor, kind: FailureKind, now = new Date()): Promise<string> {
	const db = securityDb();
	if (!db) throw new StepUpError(m.auth_unavailable());
	const id = crypto.randomUUID();
	const email = actor.email.trim().toLowerCase();
	const since = new Date(now.getTime() - LOCK_MINUTES * 60_000).toISOString();
	const reserved = await db
		.prepare(
			`INSERT INTO security_events (id, site_id, user_id, email, kind, severity, ip, country, user_agent, path, detail, created_at)
			 SELECT ?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?
			 WHERE (SELECT COUNT(*) FROM security_events
			        WHERE email = ? AND kind IN ('login_failed', 'twofa_failed') AND created_at >= ?) < ${LOCK_FAILURES}`
		)
		.bind(
			id,
			actor.userId,
			email,
			kind,
			SECURITY_EVENTS[kind].severity,
			actor.context.ip,
			actor.context.country,
			actor.context.userAgent,
			actor.context.path,
			JSON.stringify({ stepUp: true }),
			now.toISOString(),
			email,
			since
		)
		.run();
	const changes = Number((reserved as { meta?: { changes?: number } }).meta?.changes ?? (reserved as { changes?: number }).changes ?? 0);
	if (changes !== 1) throw new StepUpError(m.auth_err_login_locked({ minutes: LOCK_MINUTES }));
	return id;
}

/** Essai réussi : l'échec réservé est retiré. */
async function releaseAttempt(id: string): Promise<void> {
	await securityDb()?.prepare('DELETE FROM security_events WHERE id = ?').bind(id).run();
}

/** Code de double authentification de la session (application TOTP). */
export async function verifySessionTotp(origin: string, headers: Headers, rawCode: unknown, actor: StepUpActor): Promise<void> {
	if (!actor.twoFactor) throw new StepUpError(m.sa_err_twofa_required());
	const auth = getAuth(origin);
	if (!auth) throw new StepUpError(m.auth_unavailable());
	const attempt = await reserveAttempt(actor, 'twofa_failed');
	const code = typeof rawCode === 'string' ? rawCode.replace(/\s/g, '') : '';
	if (!/^\d{6}$/.test(code)) throw new StepUpError(m.sa_err_totp());
	try {
		await auth.api.verifyTOTP({ body: { code }, headers });
	} catch (err) {
		if (err instanceof APIError) throw new StepUpError(m.sa_err_totp());
		throw err;
	}
	await releaseAttempt(attempt);
}

/** Mot de passe de la session. */
export async function verifySessionPassword(origin: string, headers: Headers, rawPassword: unknown, actor: StepUpActor): Promise<void> {
	const auth = getAuth(origin);
	if (!auth) throw new StepUpError(m.auth_unavailable());
	const attempt = await reserveAttempt(actor, 'login_failed');
	const password = typeof rawPassword === 'string' ? rawPassword : '';
	if (!password || password.length > 128) throw new StepUpError(m.sa_err_password());
	try {
		await auth.api.verifyPassword({ body: { password }, headers });
	} catch (err) {
		if (err instanceof APIError) throw new StepUpError(m.sa_err_password());
		throw err;
	}
	await releaseAttempt(attempt);
}
