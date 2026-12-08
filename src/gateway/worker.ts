/**
 * LIGHTFRAME — Worker d'aiguillage (`<slug>-web`) : porte le domaine du site et transmet chaque
 * requête au Worker des pages (liaison PAGES) ou à l'application (liaison APP).
 *
 * Turbo Gateway : pour un visiteur anonyme demandant une page HTML sans paramètre d'adresse,
 * l'aiguillage sert directement le HTML déjà prêt depuis le cache Cloudflare ou D1 (`page_cache`),
 * sans réveiller le Worker SvelteKit `<slug>-pages`. Sur un cache MISS, il délègue à `PAGES`, qui
 * rend la page, retire le JS client et remplit le cache pour les visites suivantes.
 *
 * Ce Worker reste en JS/TS pur (~3 à 4 Ko, zéro Svelte) et ne sert qu'à la flotte Cloudflare :
 * une instance auto-hébergée garde l'application complète seule.
 */
import type { D1Like } from '#lib/db/d1-adapter.js';
import { readStoredPage } from '#lib/server/page-store.js';
import { routeRequest } from './route.js';

export interface GatewayEnv {
	PAGES: Fetcher;
	APP: Fetcher;
	AUTH_DB?: D1Like;
	LF_BUILD_ID?: string;
	CF_ZONE_ID?: string;
}

interface EdgeCache {
	match(key: Request): Promise<Response | undefined>;
}

const CLIENT_CACHE_CONTROL = 'public, max-age=0, must-revalidate';

function isGatewayCacheableHtml(request: Request, url: URL): boolean {
	if (request.method !== 'GET' || url.search !== '') return false;
	if (url.pathname.startsWith('/_app/') || url.pathname.startsWith('/r2/')) return false;
	return (request.headers.get('accept') ?? '').includes('text/html');
}

function buildCacheKey(url: URL, version: string): Request {
	return new Request(`${url.origin}${url.pathname}?__lf=${encodeURIComponent(version)}`);
}

function cachedVisitorResponse(response: Response): Response {
	const headers = new Headers(response.headers);
	headers.set('Cache-Control', CLIENT_CACHE_CONTROL);
	headers.set('X-LF-Cache', 'HIT');
	headers.set('X-LF-Edge', 'gateway');
	headers.delete('Cache-Tag');
	return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}

function defaultEdgeCache(): EdgeCache | undefined {
	return typeof caches !== 'undefined' ? (caches as unknown as { default?: EdgeCache }).default : undefined;
}

export async function lookupGatewayCache(request: Request, env: GatewayEnv, now = Date.now()): Promise<Response | null> {
	const version = typeof env.LF_BUILD_ID === 'string' ? env.LF_BUILD_ID.trim() : '';
	if (!version) return null;
	const url = new URL(request.url);
	if (!isGatewayCacheableHtml(request, url)) return null;

	const key = buildCacheKey(url, version);
	const zoneId = typeof env.CF_ZONE_ID === 'string' ? env.CF_ZONE_ID.trim() : '';
	if (zoneId) {
		const edge = defaultEdgeCache();
		if (edge) {
			try {
				const hit = await edge.match(key);
				if (hit) return cachedVisitorResponse(hit);
			} catch (error) {
				console.error('[gateway] cache edge illisible', error);
			}
		}
	}

	if (env.AUTH_DB) {
		try {
			const found = await readStoredPage(env.AUTH_DB, key.url, now);
			if (found.page) {
				return cachedVisitorResponse(new Response(found.page.body, { headers: found.page.headers }));
			}
		} catch (error) {
			// Migration 0054 non encore appliquée ou lecture D1 indisponible : repli vers PAGES.
			console.error('[gateway] page_cache D1 illisible', error);
		}
	}

	return null;
}

export default {
	async fetch(request, env) {
		if (routeRequest(request) !== 'pages') return env.APP.fetch(request);
		const hit = await lookupGatewayCache(request, env);
		if (hit) return hit;
		return env.PAGES.fetch(request);
	}
} satisfies ExportedHandler<GatewayEnv>;
