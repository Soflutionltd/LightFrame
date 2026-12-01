/**
 * LIGHTFRAME — Vérification Cloudflare Turnstile des formulaires publics.
 *
 * Variables d'instance : `TURNSTILE_SITE_KEY` (publique, envoyée au navigateur)
 * et `TURNSTILE_SECRET_KEY` (secret Worker). Sans secret, le contrôle est sauté.
 *
 * Choix produit : un contact commercial ne se perd jamais. Si Turnstile est
 * injoignable ou que le widget n'a pas pu se charger, la demande passe en
 * « non vérifiée ». Seul un jeton que Cloudflare déclare invalide est refusé.
 */

import type { InquiryBotCheck } from '#lib/types/inquiry.js';

export type TurnstileOutcome = InquiryBotCheck | 'rejected';

const SITEVERIFY_URL = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';
const TIMEOUT_MS = 5000;

/** Codes où le visiteur est en cause (jeton faux, rejoué ou expiré). Les autres viennent de notre configuration ou de Cloudflare. */
const VISITOR_ERRORS = new Set(['invalid-input-response', 'timeout-or-duplicate']);

function envString(env: Record<string, unknown> | undefined, key: string): string | null {
	const value = env?.[key];
	return typeof value === 'string' && value.trim() ? value.trim() : null;
}

export function turnstileSiteKey(env: Record<string, unknown> | undefined): string | null {
	return envString(env, 'TURNSTILE_SITE_KEY');
}

interface CheckTurnstileArgs {
	env: Record<string, unknown> | undefined;
	token: string;
	remoteIp: string | null;
	fetchFn?: typeof fetch;
}

export async function checkTurnstile({
	env,
	token,
	remoteIp,
	fetchFn = fetch
}: CheckTurnstileArgs): Promise<TurnstileOutcome> {
	const secret = envString(env, 'TURNSTILE_SECRET_KEY');
	if (!secret) return 'skipped';
	if (!token) return 'unverified';

	const body = new FormData();
	body.append('secret', secret);
	body.append('response', token);
	if (remoteIp) body.append('remoteip', remoteIp);

	let result: { success?: boolean; 'error-codes'?: string[] };
	try {
		const res = await fetchFn(SITEVERIFY_URL, {
			method: 'POST',
			body,
			signal: AbortSignal.timeout(TIMEOUT_MS)
		});
		if (!res.ok) {
			console.error('[turnstile] siteverify HTTP', res.status);
			return 'unverified';
		}
		result = await res.json();
	} catch (err) {
		console.error('[turnstile] siteverify injoignable', err);
		return 'unverified';
	}

	if (result.success === true) return 'passed';

	const codes = result['error-codes'] ?? [];
	if (codes.some((code) => VISITOR_ERRORS.has(code))) return 'rejected';

	console.error('[turnstile] siteverify en erreur', codes);
	return 'unverified';
}
