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
 * Sans zone ni jeton (adresse provisoire, installation sans domaine chez Cloudflare), les mêmes
 * pages sont rangées dans la base du site (`page-store.ts`) : une requête les relit au lieu de
 * refaire le rendu. Toute écriture visible d'un visiteur fait avancer le numéro de version du
 * contenu, et les pages rangées sous l'ancien numéro ne sont plus servies.
 *
 * Filet de sécurité : une page ne reste jamais plus de `MAX_AGE_SECONDS` en cache. Un article
 * programmé devient visible sans écriture en base, et une purge peut échouer.
 */
import type { D1Like } from '#lib/db/d1-adapter.js';
import { expireStoredPages, readStoredPage, writeStoredPage, type StoredHeaders } from './page-store.js';
import { getEdgeCache, getEnvString, runInBackground, type EnvBindings } from './platform.js';
import { MemoryLruHtmlCache, type HtmlCacheAdapter } from './html-cache.js';
import { hasSessionCookie } from './session-cookie.js';
import { extensionPublicCacheTables } from '#lib/extensions/server.js';

export const CACHE_TAG = 'lf-html';
export const MAX_AGE_SECONDS = 300;
export const NOT_FOUND_MAX_AGE_SECONDS = 60;
const STORED_STATUS_HEADER = 'x-lf-stored-status';
const PURGE_DELAY_MS = 1500;
const CLIENT_CACHE_CONTROL = 'public, max-age=0, must-revalidate';

export interface PublicCacheConfig {
	zoneId: string;
	token: string;
}

/** Optional process-local RAM cache for VPS / Node hosts (`LF_MEMORY_CACHE=1`). */
let processMemoryCache: HtmlCacheAdapter | null = null;
let autoMemoryCache: MemoryLruHtmlCache | null = null;

/** Injects or disables a custom L1 HTML cache (useful on VPS / Node or in tests). */
export function setProcessHtmlCache(cache: HtmlCacheAdapter | null): void {
	processMemoryCache = cache;
}

function activeMemoryCache(bindings?: EnvBindings): HtmlCacheAdapter | null {
	if (processMemoryCache) return processMemoryCache;
	if (getEnvString('LF_MEMORY_CACHE', bindings) !== '1') return null;
	if (!autoMemoryCache) autoMemoryCache = new MemoryLruHtmlCache();
	return autoMemoryCache;
}

export function publicCacheConfig(bindings?: EnvBindings): PublicCacheConfig | null {
	const zoneId = getEnvString('CF_ZONE_ID', bindings);
	const token = getEnvString('CF_PURGE_TOKEN', bindings);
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
	headers.delete(STORED_STATUS_HEADER);
	return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}

/** Copie à ranger dans le cache : durée de vie bornée et étiquette de purge. */
export function forCache(response: Response, maxAgeSeconds = MAX_AGE_SECONDS): Response {
	const headers = new Headers(response.headers);
	headers.set('Cache-Control', `public, s-maxage=${maxAgeSeconds}`);
	headers.set('Cache-Tag', CACHE_TAG);
	return new Response(response.body, { status: response.status, headers });
}

function responseFromStored(body: string, storedHeaders: StoredHeaders): Response {
	let status = 200;
	const headers = new Headers();
	for (const [name, value] of storedHeaders) {
		if (name.toLowerCase() === STORED_STATUS_HEADER) {
			const parsed = Number(value);
			if (parsed === 200 || parsed === 404) status = parsed;
			continue;
		}
		headers.append(name, value);
	}
	return new Response(body, { status, headers });
}

/** Réponse en cache pour cette requête de visiteur, ou null (Edge Cloudflare ou RAM VPS). */
export async function matchPublicCache(request: Request, url: URL, version: string, now = Date.now()): Promise<Response | null> {
	if (!isCacheableRequest(request, url)) return null;
	const key = cacheKey(url, version);
	const edge = publicCacheConfig() ? getEdgeCache() : null;
	if (edge) {
		const hit = await edge.match(key);
		if (hit) return forVisitor(hit, 'HIT');
	}
	const memory = activeMemoryCache();
	if (memory) {
		const entry = await memory.match(key.url, now);
		if (entry) return forVisitor(responseFromStored(entry.body, entry.headers), 'HIT');
	}
	return null;
}

/** Résultat d'une lecture dans la base : la page prête, et la version du contenu lue avant le rendu. */
export interface StoredPageMatch {
	response: Response | null;
	/** Null quand rien ne doit être rangé : requête hors cache, ou base illisible. */
	generation: number | null;
}

/** Page rangée dans la base du site pour cette requête de visiteur. */
export async function matchStoredPage(
	db: D1Like | null,
	request: Request,
	url: URL,
	version: string,
	now = Date.now()
): Promise<StoredPageMatch> {
	if (!db || !isCacheableRequest(request, url)) return { response: null, generation: null };
	try {
		const found = await readStoredPage(db, cacheKey(url, version).url, now);
		if (!found.page) return { response: null, generation: found.generation };
		return { response: forVisitor(responseFromStored(found.page.body, found.page.headers), 'HIT'), generation: found.generation };
	} catch (error) {
		// Base en retard d'une migration : la page est rendue comme avant, et rien n'est rangé.
		console.error('[cache] pages rangées illisibles', error);
		return { response: null, generation: null };
	}
}

/** En-têtes propres à une réponse ou à un visiteur : jamais rangés avec la page. */
const UNSTORED_HEADERS = new Set(['cache-control', 'cache-tag', 'content-encoding', 'content-length', 'server-timing', 'set-cookie', 'x-lf-cache', STORED_STATUS_HEADER]);

function storableHeaders(headers: Headers, status: number): StoredHeaders {
	const kept: StoredHeaders = [];
	headers.forEach((value, name) => {
		if (!UNSTORED_HEADERS.has(name.toLowerCase())) kept.push([name, value]);
	});
	if (status !== 200) kept.push([STORED_STATUS_HEADER, String(status)]);
	return kept;
}

export interface StorePublicPageOptions {
	/** Cache HTML 404 responses for `NOT_FOUND_MAX_AGE_SECONDS` (60 s), cleared on publish. */
	cacheNotFound?: boolean;
}

/**
 * Range la page rendue (après la réponse) et renvoie la copie pour le visiteur : dans le cache du
 * réseau si le site a une zone et un jeton, et dans la base du site sous la version du contenu lue
 * avant le rendu. Ne range rien si la réponse pose un cookie ou n'est pas cachable.
 */
export function storePublicPage(
	db: D1Like | null,
	request: Request,
	url: URL,
	version: string,
	generation: number | null,
	response: Response,
	now = Date.now(),
	options: StorePublicPageOptions = {}
): Response {
	if (!isCacheableRequest(request, url)) return response;
	const isCachedNotFound =
		options.cacheNotFound === true &&
		response.status === 404 &&
		(response.headers.get('content-type') ?? '').toLowerCase().includes('text/html');
	if ((response.status !== 200 && !isCachedNotFound) || response.headers.has('set-cookie')) return response;
	if (/\b(?:no-store|private)\b/i.test(response.headers.get('cache-control') ?? '')) return response;
	const edge = publicCacheConfig() ? getEdgeCache() : null;
	const memory = activeMemoryCache();
	const inStore = db !== null && generation !== null;
	if (!edge && !memory && !inStore) return response;
	const maxAgeSeconds = isCachedNotFound ? NOT_FOUND_MAX_AGE_SECONDS : MAX_AGE_SECONDS;
	const key = cacheKey(url, version);
	if (edge) {
		runInBackground(
			edge
				.put(key, forCache(response.clone(), maxAgeSeconds))
				.catch((error: unknown) => console.error('[cache] page non rangée', error))
		);
	}
	if (memory || inStore) {
		const copy = response.clone();
		const expiresAt = now + maxAgeSeconds * 1000;
		const headers = storableHeaders(copy.headers, response.status);
		runInBackground(
			copy.text().then(async (body) => {
				if (memory) {
					await memory
						.put(key.url, { headers, body, expiresAt })
						.catch((error: unknown) => console.error('[cache] page non rangée en mémoire', error));
				}
				if (inStore && db !== null && generation !== null) {
					await writeStoredPage(db, { key: key.url, generation, headers, body, expiresAt }).catch((error: unknown) =>
						console.error('[cache] page non rangée dans la base', error)
					);
				}
			})
		);
	}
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
	const memory = activeMemoryCache();
	if (memory) {
		runInBackground(memory.invalidateAll());
	}
	const config = publicCacheConfig();
	if (!config) return;
	lastPurgeRequest += 1;
	const rank = lastPurgeRequest;
	runInBackground(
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

/** Rang de la dernière écriture de contenu vue par cet isolat, et rafale d'écritures en cours. */
let lastExpiryRequest = 0;
let expiryBurstOpen = false;

/**
 * Périme les pages rangées dans la base après un changement de contenu. La version avance tout de
 * suite, pour qu'aucune page d'avant ne soit plus servie, puis une seconde fois un instant après
 * la dernière écriture de la rafale : une page rendue entre-temps, avant que l'écriture ne soit
 * faite, ne reste donc pas rangée.
 */
export function scheduleStoredPagesExpiry(db: D1Like): void {
	lastExpiryRequest += 1;
	const rank = lastExpiryRequest;
	const expire = () => expireStoredPages(db).catch((error: unknown) => console.error('[cache] pages rangées non périmées', error));
	if (!expiryBurstOpen) {
		expiryBurstOpen = true;
		runInBackground(expire());
	}
	runInBackground(
		new Promise<void>((resolve) => setTimeout(resolve, PURGE_DELAY_MS)).then(async () => {
			if (rank !== lastExpiryRequest) return;
			expiryBurstOpen = false;
			await expire();
		})
	);
}

/**
 * Préchauffe le cache public (`page_cache` + Edge/RAM) juste après une publication : attend la fin de
 * la rafale d'invalidation puis demande la page en visiteur anonyme, pour que même le premier vrai
 * visiteur reçoive une réponse déjà prête depuis l'aiguillage.
 */
export function schedulePublicCacheWarm(origin: string, path: string | null, fetcher: typeof fetch = fetch): void {
	if (!origin || !path || !path.startsWith('/')) return;
	const target = `${origin.replace(/\/+$/, '')}${path}`;
	runInBackground(
		new Promise<void>((resolve) => setTimeout(resolve, PURGE_DELAY_MS + 250)).then(async () => {
			try {
				await fetcher(target, {
					method: 'GET',
					headers: { accept: 'text/html' },
					credentials: 'omit',
					redirect: 'follow'
				});
			} catch (error) {
				console.error('[cache] préchauffage impossible', error);
			}
		})
	);
}

/** Tables lues par le rendu des pages mises en cache (cœur + extensions enregistrées). */
const PUBLIC_TABLES = extensionPublicCacheTables();

/**
 * Colonnes sans effet pour un visiteur (brouillons, compteurs, suivi technique) : une mise à jour
 * qui ne touche qu'elles ne vide pas le cache. Le compteur d'une redirection, écrit à chaque
 * ancienne adresse demandée, viderait sinon le cache en continu.
 */
const DRAFT_COLUMNS: Record<string, ReadonlySet<string>> = {
	pages: new Set(['content', 'updated_at', 'revision', 'draft_editors', 'unpublished_editors', 'publish_at', 'publish_by']),
	posts: new Set(['draft', 'updated_at', 'revision']),
	template_parts: new Set(['title', 'content', 'updated_at']),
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
 * Base D1 qui périme les pages en cache dès qu'une écriture de contenu public est préparée : purge
 * du cache du réseau (un instant plus tard, donc après l'exécution de la requête) et nouvelle
 * version du contenu pour les pages rangées dans la base.
 */
export function withPublicCachePurge<T extends D1Like>(db: T): T {
	return new Proxy(db, {
		get(target, property) {
			const value = Reflect.get(target, property, target) as unknown;
			if (typeof value !== 'function') return value;
			if (property !== 'prepare' && property !== 'exec') return value.bind(target);
			return (sql: string, ...rest: unknown[]) => {
				// `exec` peut porter plusieurs requêtes à la suite.
				if (sql.split(';').some(changesPublicContent)) {
					schedulePublicCachePurge();
					scheduleStoredPagesExpiry(target);
				}
				return (value as (...args: unknown[]) => unknown).call(target, sql, ...rest);
			};
		}
	});
}
