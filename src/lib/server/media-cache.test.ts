import { afterEach, describe, expect, it, vi } from 'vitest';
import {
	etagMatches,
	isCacheableMediaType,
	matchMediaCache,
	mediaCacheKey,
	mediaCacheTag,
	purgeMediaZoneCache,
	storeMediaCache
} from './media-cache';

const originalCaches = (globalThis as { caches?: unknown }).caches;

afterEach(() => {
	(globalThis as { caches?: unknown }).caches = originalCaches;
});

describe('media-cache', () => {
	it('matches strong, weak, wildcard, and list ETags per RFC 9110', () => {
		expect(etagMatches('"abc123"', '"abc123"')).toBe(true);
		expect(etagMatches('W/"abc123"', '"abc123"')).toBe(true);
		expect(etagMatches('"xyz", W/"abc123"', '"abc123"')).toBe(true);
		expect(etagMatches('*', '"abc123"')).toBe(true);
		expect(etagMatches('"other"', '"abc123"')).toBe(false);
		expect(etagMatches(null, '"abc123"')).toBe(false);
	});

	it('excludes audio and video from edge caching', () => {
		expect(isCacheableMediaType('image/webp')).toBe(true);
		expect(isCacheableMediaType('application/pdf')).toBe(true);
		expect(isCacheableMediaType('video/mp4')).toBe(false);
		expect(isCacheableMediaType('audio/mpeg')).toBe(false);
	});

	it('serves cached media and returns 304 when If-None-Match matches', async () => {
		const store = new Map<string, Response>();
		(globalThis as { caches?: unknown }).caches = {
			default: {
				match: async (req: Request) => store.get(req.url)?.clone(),
				put: async (req: Request, res: Response) => {
					store.set(req.url, res);
				},
				delete: async (req: Request) => store.delete(req.url)
			}
		};

		const origin = 'https://example.com';
		const key = 'site-1/photo.webp';
		const fresh = new Response('binary-webp', {
			status: 200,
			headers: { 'content-type': 'image/webp', etag: '"v1"' }
		});
		storeMediaCache(origin, key, fresh);
		await new Promise((r) => setTimeout(r, 10));

		const hit = await matchMediaCache(new Request('https://example.com/r2/site-1/photo.webp'), origin, key);
		expect(hit?.status).toBe(200);
		expect(hit?.headers.get('x-lf-cache')).toBe('HIT');
		expect(hit?.headers.get('cache-tag')).toBeNull();
		expect(await hit?.text()).toBe('binary-webp');

		const notMod = await matchMediaCache(
			new Request('https://example.com/r2/site-1/photo.webp', { headers: { 'if-none-match': 'W/"v1"' } }),
			origin,
			key
		);
		expect(notMod?.status).toBe(304);
		expect(notMod?.headers.get('x-lf-cache')).toBe('HIT');
	});

	it('skips edge cache on Range requests', async () => {
		const match = vi.fn();
		(globalThis as { caches?: unknown }).caches = {
			default: { match, put: vi.fn() }
		};
		const hit = await matchMediaCache(
			new Request('https://example.com/r2/site-1/file.bin', { headers: { range: 'bytes=0-10' } }),
			'https://example.com',
			'site-1/file.bin'
		);
		expect(hit).toBeNull();
		expect(match).not.toHaveBeenCalled();
	});

	it('purges Cloudflare zone cache with tags and files', async () => {
		const calls: Array<{ url: string; body: Record<string, unknown> }> = [];
		const fetcher = (async (input: RequestInfo | URL, init?: RequestInit) => {
			calls.push({ url: String(input), body: JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown> });
			return new Response(JSON.stringify({ success: true }), { status: 200 });
		}) as typeof fetch;

		const ok = await purgeMediaZoneCache(
			{ zoneId: 'z1', token: 'tok' },
			['site-1/a.webp', 'site-1/a-400w.webp'],
			'https://example.com',
			fetcher
		);
		expect(ok).toBe(true);
		expect(calls).toHaveLength(1);
		expect(calls[0].url).toBe('https://api.cloudflare.com/client/v4/zones/z1/purge_cache');
		expect(calls[0].body).toEqual({
			tags: [mediaCacheTag('site-1/a.webp'), mediaCacheTag('site-1/a-400w.webp')],
			files: [mediaCacheKey('https://example.com', 'site-1/a.webp').url, mediaCacheKey('https://example.com', 'site-1/a-400w.webp').url]
		});
	});
});
