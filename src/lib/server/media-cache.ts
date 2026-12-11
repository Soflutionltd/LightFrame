/**
 * LIGHTFRAME — Edge cache and ETag validation for media served via `/r2/[...key]`.
 *
 * Caches non-streaming media (images, fonts, documents) in the Cloudflare Edge cache for 1 year,
 * answers `If-None-Match` with `304 Not Modified`, and purges original + variants automatically
 * whenever a media item is replaced or deleted.
 */
import { getEdgeCache, runInBackground } from './platform';
import { publicCacheConfig, type PublicCacheConfig } from './public-cache';

export const MEDIA_CACHE_MAX_AGE_SECONDS = 31_536_000;
const PURGE_CHUNK_SIZE = 30;

/** Tag used for Cloudflare zone purge on media delete/replace. */
export function mediaCacheTag(key: string): string {
	return `lf-media-${key.replace(/[^a-zA-Z0-9._:/-]/g, '_').slice(0, 180)}`;
}

/** Normalized Edge cache key for a media R2 object key. */
export function mediaCacheKey(origin: string, key: string): Request {
	const cleanOrigin = origin.replace(/\/+$/, '');
	const cleanKey = key.replace(/^\/+/, '');
	return new Request(`${cleanOrigin}/r2/${cleanKey}`);
}

/** Skip caching for streaming media types (audio/video) that rely on Range requests. */
export function isCacheableMediaType(contentType: string | null): boolean {
	if (!contentType) return true;
	const lower = contentType.trim().toLowerCase();
	return !lower.startsWith('audio/') && !lower.startsWith('video/');
}

function normalizeEtag(raw: string): string {
	const trimmed = raw.trim();
	const withoutWeak = trimmed.startsWith('W/') || trimmed.startsWith('w/') ? trimmed.slice(2).trim() : trimmed;
	return withoutWeak.replace(/^"(.*)"$/, '$1');
}

/** RFC 9110 weak comparison for `If-None-Match` against an object's `ETag`. */
export function etagMatches(ifNoneMatch: string | null, etag: string | null): boolean {
	if (!ifNoneMatch || !etag) return false;
	const trimmed = ifNoneMatch.trim();
	if (trimmed === '*') return true;
	const target = normalizeEtag(etag);
	if (!target) return false;
	return trimmed.split(',').some((candidate) => normalizeEtag(candidate) === target);
}

/** Builds a `304 Not Modified` response preserving cache headers and ETag. */
export function notModifiedResponse(etag: string, cacheControl: string, cacheState: 'HIT' | 'MISS'): Response {
	const headers = new Headers();
	headers.set('etag', etag);
	headers.set('cache-control', cacheControl);
	headers.set('x-lf-cache', cacheState);
	return new Response(null, { status: 304, headers });
}

/** Looks up a media object in the Edge cache (returns `304` on matching `If-None-Match`). */
export async function matchMediaCache(request: Request, origin: string, key: string): Promise<Response | null> {
	if (request.method !== 'GET' || request.headers.has('range')) return null;
	const edge = getEdgeCache();
	if (!edge) return null;
	const hit = await edge.match(mediaCacheKey(origin, key));
	if (!hit) return null;
	const etag = hit.headers.get('etag');
	const cacheControl = hit.headers.get('cache-control') ?? `public, max-age=${MEDIA_CACHE_MAX_AGE_SECONDS}, immutable`;
	if (etag && etagMatches(request.headers.get('if-none-match'), etag)) {
		return notModifiedResponse(etag, cacheControl, 'HIT');
	}
	const headers = new Headers(hit.headers);
	headers.delete('cache-tag');
	headers.set('x-lf-cache', 'HIT');
	return new Response(hit.body, { status: hit.status, statusText: hit.statusText, headers });
}

/** Stores a media response in the Edge cache in the background (1-year TTL, tagged for purge). */
export function storeMediaCache(origin: string, key: string, response: Response): void {
	if (response.status !== 200) return;
	if (!isCacheableMediaType(response.headers.get('content-type'))) return;
	const edge = getEdgeCache();
	if (!edge) return;
	const cachedHeaders = new Headers(response.headers);
	cachedHeaders.set('cache-control', `public, max-age=${MEDIA_CACHE_MAX_AGE_SECONDS}, s-maxage=${MEDIA_CACHE_MAX_AGE_SECONDS}`);
	cachedHeaders.set('cache-tag', mediaCacheTag(key));
	cachedHeaders.delete('x-lf-cache');
	const cached = new Response(response.clone().body, { status: 200, headers: cachedHeaders });
	runInBackground(
		edge
			.put(mediaCacheKey(origin, key), cached)
			.catch((error: unknown) => console.error('[media-cache] store failed', error))
	);
}

/** Purges Cloudflare zone cache by tags and/or exact URLs for the given media keys. */
export async function purgeMediaZoneCache(
	config: PublicCacheConfig,
	keys: readonly string[],
	origin?: string | null,
	fetcher: typeof fetch = fetch
): Promise<boolean> {
	const uniqueKeys = [...new Set(keys.map((k) => k.replace(/^\/+/, '')).filter(Boolean))];
	if (uniqueKeys.length === 0) return true;
	let allOk = true;
	for (let i = 0; i < uniqueKeys.length; i += PURGE_CHUNK_SIZE) {
		const chunk = uniqueKeys.slice(i, i + PURGE_CHUNK_SIZE);
		const tags = chunk.map(mediaCacheTag);
		const files = origin ? chunk.map((k) => `${origin.replace(/\/+$/, '')}/r2/${k}`) : undefined;
		const response = await fetcher(`https://api.cloudflare.com/client/v4/zones/${config.zoneId}/purge_cache`, {
			method: 'POST',
			headers: { authorization: `Bearer ${config.token}`, 'content-type': 'application/json' },
			body: JSON.stringify(files ? { tags, files } : { tags })
		});
		if (!response.ok) {
			console.error(`[media-cache] zone purge refused (${response.status})`);
			allOk = false;
		}
	}
	return allOk;
}

/** Schedules Edge + Cloudflare zone purge for deleted or replaced media keys. */
export function scheduleMediaCachePurge(keys: readonly string[], origin?: string | null): void {
	const uniqueKeys = [...new Set(keys.map((k) => k.replace(/^\/+/, '')).filter(Boolean))];
	if (uniqueKeys.length === 0) return;
	const edge = getEdgeCache();
	if (edge && typeof edge.delete === 'function' && origin) {
		for (const key of uniqueKeys) {
			runInBackground(
				edge
					.delete(mediaCacheKey(origin, key))
					.catch((error: unknown) => console.error('[media-cache] edge delete failed', error))
			);
		}
	}
	const config = publicCacheConfig();
	if (config) {
		runInBackground(
			purgeMediaZoneCache(config, uniqueKeys, origin).catch((error: unknown) =>
				console.error('[media-cache] zone purge failed', error)
			)
		);
	}
}
