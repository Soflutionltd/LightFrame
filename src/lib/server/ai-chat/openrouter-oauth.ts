/**
 * LIGHTFRAME — Connexion OpenRouter en un clic (OAuth PKCE S256).
 *
 * Documentation officielle : https://openrouter.ai/docs/guides/overview/auth/oauth
 *  1. `start` génère un `code_verifier` + `code_challenge` (SHA-256 base64url) + `state` aléatoire,
 *     les chiffre dans un cookie HttpOnly (10 min), et renvoie l'URL `https://openrouter.ai/auth?...`.
 *  2. `callback` vérifie `state`, échange `code` + `code_verifier` auprès de
 *     `POST https://openrouter.ai/api/v1/auth/keys` et récupère la clé API de l'utilisateur.
 */

import { decryptSecret, encryptSecret } from '#lib/server/backup/secret.js';

export const OPENROUTER_PKCE_COOKIE = 'lf_or_pkce';
const PKCE_COOKIE_PURPOSE = 'openrouter-oauth-pkce';
const PKCE_TTL_MS = 10 * 60 * 1000;

export interface OpenRouterPkceState {
	state: string;
	codeVerifier: string;
	siteId: string;
	returnTo: string;
	popup: boolean;
	createdAt: number;
}

function toBase64Url(bytes: Uint8Array): string {
	let binary = '';
	for (const byte of bytes) binary += String.fromCharCode(byte);
	return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

export async function createPkcePair(): Promise<{ codeVerifier: string; codeChallenge: string; state: string }> {
	const verifierBytes = crypto.getRandomValues(new Uint8Array(32));
	const stateBytes = crypto.getRandomValues(new Uint8Array(18));
	const codeVerifier = toBase64Url(verifierBytes);
	const state = toBase64Url(stateBytes);
	const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(codeVerifier));
	const codeChallenge = toBase64Url(new Uint8Array(digest));
	return { codeVerifier, codeChallenge, state };
}

export function buildOpenRouterAuthUrl(params: { callbackUrl: string; codeChallenge: string }): string {
	const url = new URL('https://openrouter.ai/auth');
	url.searchParams.set('callback_url', params.callbackUrl);
	url.searchParams.set('code_challenge', params.codeChallenge);
	url.searchParams.set('code_challenge_method', 'S256');
	return url.toString();
}

export async function sealPkceCookie(payload: OpenRouterPkceState, secret: string): Promise<string> {
	return await encryptSecret(JSON.stringify(payload), secret, PKCE_COOKIE_PURPOSE);
}

export async function openPkceCookie(cookieValue: string, secret: string, now = Date.now()): Promise<OpenRouterPkceState | null> {
	if (!cookieValue || !secret) return null;
	try {
		const raw = await decryptSecret(cookieValue, secret, PKCE_COOKIE_PURPOSE);
		const parsed = JSON.parse(raw) as Partial<OpenRouterPkceState>;
		if (
			typeof parsed.state !== 'string' ||
			typeof parsed.codeVerifier !== 'string' ||
			typeof parsed.siteId !== 'string' ||
			typeof parsed.returnTo !== 'string' ||
			typeof parsed.createdAt !== 'number'
		) {
			return null;
		}
		if (now - parsed.createdAt > PKCE_TTL_MS) return null;
		return {
			state: parsed.state,
			codeVerifier: parsed.codeVerifier,
			siteId: parsed.siteId,
			returnTo: parsed.returnTo,
			popup: Boolean(parsed.popup),
			createdAt: parsed.createdAt
		};
	} catch {
		return null;
	}
}

export async function exchangeOpenRouterCode(params: {
	code: string;
	codeVerifier: string;
	fetcher?: typeof fetch;
}): Promise<{ key: string; userId?: string }> {
	const fetcher = params.fetcher ?? fetch;
	const res = await fetcher('https://openrouter.ai/api/v1/auth/keys', {
		method: 'POST',
		headers: { 'content-type': 'application/json' },
		body: JSON.stringify({
			code: params.code,
			code_verifier: params.codeVerifier,
			code_challenge_method: 'S256'
		})
	});

	const payload = (await res.json().catch(() => ({}))) as {
		key?: unknown;
		user_id?: unknown;
		error?: { message?: string } | string;
	};

	if (!res.ok || typeof payload.key !== 'string' || !payload.key.trim()) {
		const detail =
			typeof payload.error === 'string'
				? payload.error
				: typeof payload.error === 'object' && payload.error?.message
					? payload.error.message
					: `HTTP ${res.status}`;
		throw new Error(`OpenRouter OAuth : ${detail}`);
	}

	return {
		key: payload.key.trim(),
		userId: typeof payload.user_id === 'string' ? payload.user_id : undefined
	};
}

/** Autorise uniquement un chemin relatif interne à LightFrame pour la redirection post-OAuth. */
export function sanitizeReturnTo(raw: unknown, fallback: string): string {
	if (typeof raw !== 'string') return fallback;
	const trimmed = raw.trim();
	if (!trimmed.startsWith('/') || trimmed.startsWith('//')) return fallback;
	return trimmed;
}
