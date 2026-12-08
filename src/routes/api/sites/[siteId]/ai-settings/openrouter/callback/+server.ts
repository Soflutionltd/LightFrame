/**
 * LIGHTFRAME — Retour OAuth PKCE OpenRouter : échange le code contre une clé API chiffrée en D1.
 * GET /api/sites/:siteId/ai-settings/openrouter/callback?code=...&state=...
 */

import { env } from 'cloudflare:workers';
import { error, redirect } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { DEFAULT_MODEL_BY_PROVIDER } from '#lib/ai/models.js';
import { getServerD1 } from '#lib/db/server.js';
import {
	exchangeOpenRouterCode,
	OPENROUTER_PKCE_COOKIE,
	openPkceCookie
} from '#lib/server/ai-chat/openrouter-oauth.js';
import { getSiteAiSettings, saveSiteAiSettings } from '#lib/server/ai-chat/settings.js';
import { requireSiteAccess } from '#lib/server/site-access.js';
import { m } from '#lib/paraglide/messages.js';

function readEnvString(key: string): string {
	const value = (env as unknown as Record<string, unknown>)[key];
	return typeof value === 'string' ? value.trim() : '';
}

function escapeHtml(text: string): string {
	return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

/** Sérialisation sûre pour un bloc `<script>` inline : neutralise `</script>`, `<`, `>`, `&` et séparateurs de ligne Unicode. */
function serializeForInlineScript(value: unknown): string {
	return JSON.stringify(value).replace(/[<>&\u2028\u2029]/g, (ch) => {
		switch (ch) {
			case '<':
				return '\\u003c';
			case '>':
				return '\\u003e';
			case '&':
				return '\\u0026';
			case '\u2028':
				return '\\u2028';
			default:
				return '\\u2029';
		}
	});
}

function popupCompletionResponse(params: { ok: boolean; siteId: string; returnTo: string; message: string }): Response {
	const payload = serializeForInlineScript({
		type: 'lf-openrouter-oauth',
		ok: params.ok,
		siteId: params.siteId,
		message: params.message
	});
	const safeHref = escapeHtml(params.returnTo);
	const safeMsg = escapeHtml(params.message);

	const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<title>OpenRouter · LightFrame</title>
<style>
  body { font-family: -apple-system, BlinkMacSystemFont, sans-serif; display: grid; place-items: center; min-height: 100vh; margin: 0; background: #fafafa; color: #111; }
  .box { max-width: 380px; padding: 24px; border-radius: 16px; background: #fff; box-shadow: 0 10px 30px rgba(0,0,0,.08); text-align: center; }
  p { margin: 0 0 14px; font-size: 14px; line-height: 1.5; color: #444; }
  a { display: inline-block; padding: 9px 16px; border-radius: 999px; background: #111; color: #fff; text-decoration: none; font-size: 13px; font-weight: 600; }
</style>
</head>
<body>
  <div class="box">
    <p>${safeMsg}</p>
    <a href="${safeHref}">LightFrame</a>
  </div>
  <script>
    (function () {
      var data = ${payload};
      try {
        if (window.opener && !window.opener.closed) {
          window.opener.postMessage(data, window.location.origin);
          window.close();
        }
      } catch (e) {}
    })();
  </script>
</body>
</html>`;

	return new Response(html, {
		status: params.ok ? 200 : 400,
		headers: {
			'content-type': 'text/html; charset=utf-8',
			'cache-control': 'no-store'
		}
	});
}

export const GET: RequestHandler = async ({ params, locals, url, cookies }) => {
	await requireSiteAccess({ locals }, params.siteId, 'admin');

	const db = getServerD1();
	const secret = readEnvString('BETTER_AUTH_SECRET');
	if (!db || !secret) throw error(503, m.aichat_err_unavailable());

	const rawCookie = cookies.get(OPENROUTER_PKCE_COOKIE) ?? '';
	cookies.delete(OPENROUTER_PKCE_COOKIE, { path: '/' });

	const stateParam = url.searchParams.get('state') ?? '';
	const codeParam = url.searchParams.get('code') ?? '';
	const fallbackReturn = `/app/sites/${encodeURIComponent(params.siteId)}/connect`;

	const pkce = await openPkceCookie(rawCookie, secret);
	if (!pkce || pkce.siteId !== params.siteId || !stateParam || pkce.state !== stateParam) {
		return popupCompletionResponse({
			ok: false,
			siteId: params.siteId,
			returnTo: fallbackReturn,
			message: m.aichat_oauth_invalid()
		});
	}

	if (!codeParam) {
		if (pkce.popup) {
			return popupCompletionResponse({
				ok: false,
				siteId: params.siteId,
				returnTo: pkce.returnTo,
				message: m.aichat_oauth_cancelled()
			});
		}
		throw redirect(303, pkce.returnTo);
	}

	try {
		const exchanged = await exchangeOpenRouterCode({
			code: codeParam,
			codeVerifier: pkce.codeVerifier
		});
		const current = await getSiteAiSettings(db, params.siteId);
		const model = current.provider === 'openrouter' && current.model ? current.model : DEFAULT_MODEL_BY_PROVIDER.openrouter;

		await saveSiteAiSettings(
			db,
			params.siteId,
			{
				provider: 'openrouter',
				model,
				apiKey: exchanged.key,
				removeApiKey: false
			},
			secret
		);

		if (pkce.popup) {
			return popupCompletionResponse({
				ok: true,
				siteId: params.siteId,
				returnTo: pkce.returnTo,
				message: m.aichat_oauth_done()
			});
		}
		const target = new URL(pkce.returnTo, url.origin);
		target.searchParams.set('aiConnected', 'openrouter');
		throw redirect(303, `${target.pathname}${target.search}`);
	} catch (err) {
		if (err && typeof err === 'object' && 'status' in err && 'location' in err) throw err;
		const msg = err instanceof Error ? err.message : m.aichat_oauth_invalid();
		return popupCompletionResponse({
			ok: false,
			siteId: params.siteId,
			returnTo: pkce.returnTo,
			message: msg
		});
	}
};
