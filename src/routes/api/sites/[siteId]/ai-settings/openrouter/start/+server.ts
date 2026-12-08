/**
 * LIGHTFRAME — Démarre la connexion OpenRouter en un clic (OAuth PKCE S256).
 * POST /api/sites/:siteId/ai-settings/openrouter/start
 */

import { env } from 'cloudflare:workers';
import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import {
	buildOpenRouterAuthUrl,
	createPkcePair,
	OPENROUTER_PKCE_COOKIE,
	sanitizeReturnTo,
	sealPkceCookie
} from '#lib/server/ai-chat/openrouter-oauth.js';
import { requireSiteAccess } from '#lib/server/site-access.js';
import { m } from '#lib/paraglide/messages.js';

function readEnvString(key: string): string {
	const value = (env as unknown as Record<string, unknown>)[key];
	return typeof value === 'string' ? value.trim() : '';
}

export const POST: RequestHandler = async ({ params, request, locals, url, cookies }) => {
	await requireSiteAccess({ locals }, params.siteId, 'admin');

	const secret = readEnvString('BETTER_AUTH_SECRET');
	if (!secret) throw error(503, m.aichat_err_unavailable());

	const body = (await request.json().catch(() => ({}))) as {
		returnTo?: unknown;
		popup?: unknown;
	};

	const fallbackReturn = `/app/sites/${encodeURIComponent(params.siteId)}/connect`;
	const returnTo = sanitizeReturnTo(body.returnTo, fallbackReturn);
	const popup = body.popup === true;

	const { codeVerifier, codeChallenge, state } = await createPkcePair();
	const sealed = await sealPkceCookie(
		{
			state,
			codeVerifier,
			siteId: params.siteId,
			returnTo,
			popup,
			createdAt: Date.now()
		},
		secret
	);

	cookies.set(OPENROUTER_PKCE_COOKIE, sealed, {
		path: '/',
		httpOnly: true,
		sameSite: 'lax',
		secure: url.protocol === 'https:',
		maxAge: 600
	});

	const callbackUrl = new URL(`/api/sites/${encodeURIComponent(params.siteId)}/ai-settings/openrouter/callback`, url.origin);
	callbackUrl.searchParams.set('state', state);

	const authUrl = buildOpenRouterAuthUrl({
		callbackUrl: callbackUrl.toString(),
		codeChallenge
	});

	return json({ authUrl });
};
