/**
 * LIGHTFRAME — Cache des pages publiques sur le réseau Cloudflare, vidé à chaque changement de contenu.
 *
 * Seules les pages servies sans hydratation à un visiteur (ni session, ni aperçu, ni paramètre
 * d'adresse) sont mises en cache (API Cache des Workers). Toute écriture en base qui change ce que
 * voit un visiteur déclenche la purge de ces pages par l'API de Cloudflare (purge par étiquette).
 *
 * Actif seulement si le site a une zone Cloudflare (`CF_ZONE_ID`) et un jeton autorisé à purger
 * (`CF_PURGE_TOKEN`) : sans purge possible, rien n'est mis en cache.
 *
 * Filet de sécurité : une page ne reste jamais plus de `MAX_AGE_SECONDS` en cache. Un article
 * programmé devient visible sans écriture en base, et une purge peut échouer.
 */
import { env, waitUntil } from 'cloudflare:workers';
import type { D1Like } from '#lib/db/d1-adapter.js';
import { hasSessionCookie } from './session-cookie.js';

export const CACHE_TAG = 'lf-html';
export const MAX_AGE_SECONDS = 300;
const PURGE_DELAY_MS = 1500;
const CLIENT_CACHE_CONTROL = 'public, max-age=0, must-revalidate';

export interface PublicCacheConfig {
	zoneId: string;
	token: string;
}

/** Cache par défaut des Workers (`caches.default`), absent des types DOM du projet. */
interface EdgeCache {
	match(key: Request): Promise<Response | undefined>;
	put(key: Request, response: Response): Promise<void>;
}
const edgeCache = (): EdgeCache => (caches as unknown as { default: EdgeCache }).default;

type Bindings = { CF_ZONE_ID?: unknown; CF_PURGE_TOKEN?: unknown };

export function publicCacheConfig(bindings: Bindings = env): PublicCacheConfig | null {
	const zoneId = typeof bindings.CF_ZONE_ID === 'string' ? bindings.CF_ZONE_ID.trim() : '';
	const token = typeof bindings.CF_PURGE_TOKEN === 'string' ? bindings.CF_PURGE_TOKEN.trim() : '';
	return zoneId && token ? { zoneId, token } : null;
}

/** Requête d'un visiteur dont la réponse peut venir du cache : page HTML, sans session ni paramètre. */
export function isCacheableRequest(request: Request, url: URL): boolean {
	if (request.method !== 'GET' || url.search !== '') return false;
	if (!(request.headers.get('accept') ?? '').includes('text/html')) return false;
	// Un membre connecté voit ses brouillons et le bouton d'édition, et un lien d'aperçu partagé
	// (cookie `lf_preview`) montre les brouillons : jamais de cache pour eux.
	return !hasSessionCookie(request) && !(request.headers.get('cookie') ?? '').includes('lf_preview');
}

/**
 * Clé de cache : l'adresse et la version du build. Une page en cache cite les fichiers CSS d'un
 * build précis ; après un déploiement, la nouvelle version ne relit donc jamais l'ancien HTML.
 */
export function cacheKey(url: URL, version: string): Request {
	return new Request(`${url.origin}${url.pathname}?__lf=${encodeURIComponent(version)}`);
}

/** Copie d'une réponse du cache ou du rendu, telle qu'elle part chez le visiteur. */
export function forVisitor(response: Response, state: 'HIT' | 'MISS'): Response {
	const headers = new Headers(response.headers);
	headers.set('Cache-Control', CLIENT_CACHE_CONTROL);
	headers.set('X-LF-Cache', state);
	headers.delete('Cache-Tag');
	return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}

/** Copie à ranger dans le cache : durée de vie bornée et étiquette de purge. */
export function forCache(response: Response): Response {
	const headers = new Headers(response.headers);
	headers.set('Cache-Control', `public, s-maxage=${MAX_AGE_SECONDS}`);
	headers.set('Cache-Tag', CACHE_TAG);
	return new Response(response.body, { status: response.status, headers });
}

/** Réponse en cache pour cette requête de visiteur, ou null. */
export async function matchPublicCache(request: Request, url: URL, version: string): Promise<Response | null> {
	if (!publicCacheConfig() || !isCacheableRequest(request, url)) return null;
	const hit = await edgeCache().match(cacheKey(url, version));
	return hit ? forVisitor(hit, 'HIT') : null;
}

/**
 * Range la page rendue dans le cache (après la réponse) et renvoie la copie pour le visiteur.
 * Ne range rien si la réponse pose un cookie ou n'est pas un succès.
 */
export function storePublicCache(request: Request, url: URL, version: string, response: Response): Response {
	if (!publicCacheConfig() || !isCacheableRequest(request, url)) return response;
	if (response.status !== 200 || response.headers.has('set-cookie')) return response;
	waitUntil(
		edgeCache()
			.put(cacheKey(url, version), forCache(response.clone()))
			.catch((error: unknown) => console.error('[cache] page non rangée', error))
	);
	return forVisitor(response, 'MISS');
}

/** Demande à Cloudflare de vider les pages en cache de la zone. Faux si la purge a échoué. */
export async function purgePublicCache(config: PublicCacheConfig, fetcher: typeof fetch = fetch): Promise<boolean> {
	const response = await fetcher(`https://api.cloudflare.com/client/v4/zones/${config.zoneId}/purge_cache`, {
		method: 'POST',
		headers: { authorization: `Bearer ${config.token}`, 'content-type': 'application/json' },
		body: JSON.stringify({ tags: [CACHE_TAG] })
	});
	if (!response.ok) console.error(`[cache] purge refusée par Cloudflare (${response.status})`);
	return response.ok;
}

/** Rang de la dernière demande de purge de cet isolat. */
let lastPurgeRequest = 0;

/**
 * Purge demandée après un changement de contenu. Les écritures d'une même action sont
 * regroupées : chaque demande attend un court instant, et seule la dernière purge vraiment.
 * Chaque attente se termine toujours, pour ne jamais retenir la requête en cours.
 */
export function schedulePublicCachePurge(): void {
	const config = publicCacheConfig();
	if (!config) return;
	lastPurgeRequest += 1;
	const rank = lastPurgeRequest;
	waitUntil(
		new Promise<void>((resolve) => setTimeout(resolve, PURGE_DELAY_MS)).then(async () => {
			// Une écriture plus récente a pris le relais : c'est elle qui purgera.
			if (rank !== lastPurgeRequest) return;
			try {
				await purgePublicCache(config);
			} catch (error) {
				console.error('[cache] purge impossible', error);
			}
		})
	);
}

/** Tables lues par le rendu des pages mises en cache. */
const PUBLIC_TABLES = new Set([
	'pages',
	'posts',
	'menus',
	'sites',
	'artworks',
	'media',
	'site_seo',
	'content_translations',
	'translation_slugs',
	'redirects',
	'site_domains',
	'collections',
	'collection_items'
]);

/**
 * Colonnes sans effet pour un visiteur (brouillons, compteurs, suivi technique) : une mise à jour
 * qui ne touche qu'elles ne vide pas le cache. Le compteur d'une redirection, écrit à chaque
 * ancienne adresse demandée, viderait sinon le cache en continu.
 */
const DRAFT_COLUMNS: Record<string, ReadonlySet<string>> = {
	pages: new Set(['content', 'updated_at', 'revision', 'draft_editors', 'unpublished_editors', 'publish_at', 'publish_by']),
	posts: new Set(['draft', 'updated_at', 'revision']),
	redirects: new Set(['hits', 'last_hit_at']),
	site_domains: new Set(['last_error', 'watch', 'checked_at'])
};

const WRITE = /^\s*(?:INSERT(?:\s+OR\s+\w+)?\s+INTO|REPLACE\s+INTO|DELETE\s+FROM|(UPDATE))\s+["`[]?(\w+)/i;

/** Noms des colonnes affectées par un `UPDATE … SET a = …, b = f(x, y) WHERE …`. */
function updatedColumns(sql: string): string[] {
	const start = sql.search(/\bSET\b/i);
	if (start === -1) return [];
	const columns: string[] = [];
	let depth = 0;
	let part = '';
	const flush = () => {
		const name = part.trim().match(/^["`[]?(\w+)/)?.[1];
		if (name) columns.push(name.toLowerCase());
		part = '';
	};
	const body = sql.slice(start + 3);
	for (let i = 0; i < body.length; i += 1) {
		const char = body[i];
		if (char === '(') depth += 1;
		else if (char === ')') depth -= 1;
		else if (depth === 0 && char === ',') {
			flush();
			continue;
		} else if (depth === 0 && /^WHERE\b/i.test(body.slice(i)) && /\s/.test(body[i - 1] ?? ' ')) break;
		part += char;
	}
	flush();
	return columns;
}

/** Vrai si la requête SQL écrit quelque chose que peut voir un visiteur. */
export function changesPublicContent(sql: string): boolean {
	const match = WRITE.exec(sql);
	const table = match?.[2]?.toLowerCase();
	if (!table || !PUBLIC_TABLES.has(table)) return false;
	const drafts = DRAFT_COLUMNS[table];
	if (!match?.[1] || !drafts) return true;
	const columns = updatedColumns(sql);
	return columns.length === 0 || columns.some((column) => !drafts.has(column));
}

/**
 * Base D1 qui demande la purge du cache dès qu'une écriture de contenu public est préparée.
 * La purge part un instant plus tard, donc après l'exécution de la requête.
 */
export function withPublicCachePurge<T extends D1Like>(db: T): T {
	if (!publicCacheConfig()) return db;
	return new Proxy(db, {
		get(target, property) {
			const value = Reflect.get(target, property, target) as unknown;
			if (typeof value !== 'function') return value;
			if (property !== 'prepare' && property !== 'exec') return value.bind(target);
			return (sql: string, ...rest: unknown[]) => {
				// `exec` peut porter plusieurs requêtes à la suite.
				if (sql.split(';').some(changesPublicContent)) schedulePublicCachePurge();
				return (value as (...args: unknown[]) => unknown).call(target, sql, ...rest);
			};
		}
	});
}
