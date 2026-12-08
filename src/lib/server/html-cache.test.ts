import { afterEach, describe, expect, it } from 'vitest';
import { DbHtmlCache, LayeredHtmlCache, MemoryLruHtmlCache } from './html-cache.js';
import { matchPublicCache, schedulePublicCachePurge, setProcessHtmlCache, storePublicPage } from './public-cache.js';
import { memoryD1 } from '../../test/memory-d1';

const entry = (body: string, expiresAt = 10_000) => ({
	headers: [['content-type', 'text/html; charset=utf-8']] as Array<[string, string]>,
	body,
	expiresAt
});

describe('MemoryLruHtmlCache', () => {
	it('stores, serves, refreshes LRU recency, and evicts oldest entry', async () => {
		const cache = new MemoryLruHtmlCache({ maxEntries: 2 });
		await cache.put('k1', entry('page-1'));
		await cache.put('k2', entry('page-2'));
		// Touch k1 so k2 becomes the least recently used.
		expect((await cache.match('k1', 1_000))?.body).toBe('page-1');

		await cache.put('k3', entry('page-3'));
		expect(await cache.match('k2', 1_000)).toBeNull();
		expect((await cache.match('k1', 1_000))?.body).toBe('page-1');
		expect((await cache.match('k3', 1_000))?.body).toBe('page-3');
		expect(cache.size).toBe(2);
	});

	it('expires stale entries and clears all entries on invalidateAll', async () => {
		const cache = new MemoryLruHtmlCache();
		await cache.put('k1', entry('page-1', 2_000));
		expect(await cache.match('k1', 2_000)).toBeNull();
		expect(cache.size).toBe(0);

		await cache.put('k2', entry('page-2', 9_000));
		await cache.invalidateAll();
		expect(await cache.match('k2', 1_000)).toBeNull();
		expect(cache.bytesUsed).toBe(0);
	});

	it('rejects entries larger than maxEntryBytes', async () => {
		const cache = new MemoryLruHtmlCache({ maxEntryBytes: 1024, maxTotalBytes: 4096 });
		expect(await cache.put('big', entry('x'.repeat(2048)))).toBe(false);
		expect(cache.size).toBe(0);
	});
});

describe('DbHtmlCache and LayeredHtmlCache', () => {
	it('warms L1 from L2 SQLite and invalidates both tiers', async () => {
		const db = memoryD1(['0054_page_cache.sql']);
		const l1 = new MemoryLruHtmlCache();
		const l2 = new DbHtmlCache(db);
		const layered = new LayeredHtmlCache(l1, l2);

		await l2.put('https://vps.example/?__lf=1', entry('<html>sql</html>', 50_000));
		expect(l1.size).toBe(0);

		const hit = await layered.match('https://vps.example/?__lf=1', 1_000);
		expect(hit?.body).toBe('<html>sql</html>');
		expect(hit?.expiresAt).toBe(50_000);
		expect(l1.size).toBe(1);
		expect((await l1.match('https://vps.example/?__lf=1', 49_000))?.body).toBe('<html>sql</html>');
		expect(await l1.match('https://vps.example/?__lf=1', 50_000)).toBeNull();

		await layered.invalidateAll();
		expect(await layered.match('https://vps.example/?__lf=1', 1_000)).toBeNull();
	});
});

describe('public-cache with VPS process memory cache', () => {
	afterEach(() => {
		setProcessHtmlCache(null);
	});

	it('serves and invalidates HTML via MemoryLruHtmlCache without Cloudflare Edge or D1', async () => {
		const ram = new MemoryLruHtmlCache();
		setProcessHtmlCache(ram);

		const url = new URL('https://vps.example/a-propos');
		const req = new Request(url.href, { headers: { accept: 'text/html' } });
		expect(await matchPublicCache(req, url, 'v1', 1_000)).toBeNull();

		const res = storePublicPage(
			null,
			req,
			url,
			'v1',
			null,
			new Response('<html>hello vps</html>', { headers: { 'content-type': 'text/html' } }),
			1_000
		);
		expect(res.headers.get('x-lf-cache')).toBe('MISS');
		await new Promise((resolve) => setTimeout(resolve, 10));

		const hit = await matchPublicCache(req, url, 'v1', 2_000);
		expect(hit).not.toBeNull();
		expect(hit?.headers.get('x-lf-cache')).toBe('HIT');
		expect(await hit?.text()).toBe('<html>hello vps</html>');

		schedulePublicCachePurge();
		await new Promise((resolve) => setTimeout(resolve, 10));
		expect(await matchPublicCache(req, url, 'v1', 2_000)).toBeNull();
	});
});
