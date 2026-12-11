import { describe, expect, it, vi } from 'vitest';
import {
	CACHE_TAG,
	cacheKey,
	changesPublicContent,
	forCache,
	forVisitor,
	isCacheableRequest,
	matchStoredPage,
	publicCacheConfig,
	purgePublicCache,
	schedulePublicCacheWarm,
	storePublicPage,
	withPublicCachePurge
} from './public-cache.js';
import { memoryD1 } from '../../test/memory-d1';

const request = (url: string, init: { method?: string; headers?: Record<string, string> } = {}) =>
	new Request(url, { method: init.method ?? 'GET', headers: { accept: 'text/html', ...init.headers } });

describe('publicCacheConfig', () => {
	it('reste inactif sans zone ou sans jeton de purge', () => {
		expect(publicCacheConfig({})).toBeNull();
		expect(publicCacheConfig({ CF_ZONE_ID: 'zone' })).toBeNull();
		expect(publicCacheConfig({ CF_PURGE_TOKEN: 'jeton' })).toBeNull();
		expect(publicCacheConfig({ CF_ZONE_ID: ' zone ', CF_PURGE_TOKEN: 'jeton' })).toEqual({ zoneId: 'zone', token: 'jeton' });
	});
});

describe('isCacheableRequest', () => {
	const check = (url: string, init?: Parameters<typeof request>[1]) => isCacheableRequest(request(url, init), new URL(url));

	it('accepte la page HTML d’un visiteur', () => {
		expect(check('https://site.example/a-propos')).toBe(true);
	});

	it('refuse l’envoi d’un événement d’application', () => {
		expect(check('https://site.example/api/collect/app', { method: 'POST' })).toBe(false);
	});

	it('refuse un membre connecté, quel que soit le préfixe du cookie', () => {
		expect(check('https://site.example/', { headers: { cookie: 'better-auth.session_token=abc' } })).toBe(false);
		expect(check('https://site.example/', { headers: { cookie: 'a=1; __Secure-better-auth.session_token=abc' } })).toBe(false);
	});

	it('refuse le destinataire d’un lien d’aperçu partagé', () => {
		expect(check('https://site.example/', { headers: { cookie: 'lf_preview=jeton' } })).toBe(false);
	});

	it('refuse tout paramètre d’adresse (aperçu, édition, recherche)', () => {
		expect(check('https://site.example/?lf-preview=jeton')).toBe(false);
		expect(check('https://site.example/search?q=peinture')).toBe(false);
	});

	it('refuse l’appel d’un écran relié, qui transmet le cookie de session', () => {
		const url = 'https://site.example/api/linked/session';
		expect(check(url, { headers: { cookie: '__Secure-better-auth.session_token=abc' } })).toBe(false);
		expect(check(url, { headers: { accept: 'application/json' } })).toBe(false);
	});

	it('refuse ce qui n’est pas une lecture de page', () => {
		expect(check('https://site.example/', { method: 'POST' })).toBe(false);
		expect(check('https://site.example/', { headers: { accept: 'application/json' } })).toBe(false);
	});
});

describe('clé et copies', () => {
	it('la clé dépend de l’adresse et de la version du build', () => {
		const url = new URL('https://site.example/blog');
		expect(cacheKey(url, '1').url).not.toBe(cacheKey(url, '2').url);
		expect(cacheKey(url, '1').url).not.toBe(cacheKey(new URL('https://autre.example/blog'), '1').url);
	});

	it('la copie rangée porte l’étiquette de purge et une durée bornée', () => {
		const stored = forCache(new Response('page', { headers: { 'content-type': 'text/html' } }));
		expect(stored.headers.get('cache-tag')).toBe(CACHE_TAG);
		expect(stored.headers.get('cache-control')).toBe('public, s-maxage=300');
	});

	it('la copie envoyée au visiteur n’est jamais gardée par son navigateur', () => {
		const sent = forVisitor(forCache(new Response('page')), 'HIT');
		expect(sent.headers.get('cache-control')).toBe('public, max-age=0, must-revalidate');
		expect(sent.headers.get('x-lf-cache')).toBe('HIT');
		expect(sent.headers.has('cache-tag')).toBe(false);
	});
});

describe('changesPublicContent', () => {
	it('ignore les lectures et les tables sans rendu public', () => {
		expect(changesPublicContent('SELECT * FROM pages WHERE id = ?')).toBe(false);
		expect(changesPublicContent('INSERT INTO analytics_events (id) VALUES (?)')).toBe(false);
		expect(changesPublicContent('INSERT INTO app_events (site_id) VALUES (?)')).toBe(false);
		expect(changesPublicContent('DELETE FROM app_events WHERE day < ?')).toBe(false);
		expect(changesPublicContent('UPDATE user SET locale = ? WHERE id = ?')).toBe(false);
	});

	it('ignore l’enregistrement d’un brouillon de page ou d’article', () => {
		expect(changesPublicContent('UPDATE pages SET content = ?, updated_at = ?, revision = revision + 1 WHERE id = ?')).toBe(false);
		expect(changesPublicContent("UPDATE pages SET content = ?, updated_at = ?, unpublished_editors = ?, draft_editors = '[]', revision = revision + 1 WHERE id = ?")).toBe(false);
		expect(changesPublicContent('UPDATE posts SET draft = ?1, revision = revision + 1 WHERE id = ?2 AND revision = ?3')).toBe(false);
		expect(changesPublicContent('UPDATE pages SET publish_at = ?1, publish_by = ?2 WHERE id = ?3')).toBe(false);
	});

	it('ignore les compteurs de redirection et le suivi technique du domaine', () => {
		expect(changesPublicContent('UPDATE redirects SET hits = hits + 1, last_hit_at = ? WHERE id = ?')).toBe(false);
		expect(changesPublicContent('UPDATE site_domains SET watch = ?, last_error = ?, checked_at = ? WHERE site_id = ?')).toBe(false);
		expect(changesPublicContent('UPDATE redirects SET to_path = ? WHERE site_id = ? AND to_path = ?')).toBe(true);
		expect(changesPublicContent("UPDATE site_domains SET phase = 'live' WHERE site_id = ?")).toBe(true);
	});

	it('repère une publication, une dépublication et un changement d’adresse', () => {
		expect(changesPublicContent("UPDATE pages SET published_content = ?, status = 'published', updated_at = ? WHERE id = ?")).toBe(true);
		expect(changesPublicContent("UPDATE pages SET status = 'draft', updated_at = ? WHERE id = ?")).toBe(true);
		expect(changesPublicContent('UPDATE pages SET slug = ?, updated_at = ? WHERE id = ?')).toBe(true);
		expect(changesPublicContent('UPDATE posts SET title = ?, status = ? WHERE id = ?')).toBe(true);
	});

	it('repère les autres écritures de contenu', () => {
		expect(changesPublicContent('UPDATE menus SET published_items = COALESCE(published_items, items), items = ?, updated_at = ? WHERE id = ?')).toBe(true);
		expect(changesPublicContent('DELETE FROM pages WHERE id = ?')).toBe(true);
		expect(changesPublicContent('INSERT OR REPLACE INTO content_translations (site_id) VALUES (?)')).toBe(true);
		expect(changesPublicContent('  update sites set settings = ? where id = ?')).toBe(true);
	});
});

describe('purgePublicCache', () => {
	it('purge par étiquette, sans jamais écrire le jeton ailleurs que dans l’en-tête', async () => {
		const fetcher = vi.fn(async () => new Response('{}', { status: 200 }));
		const ok = await purgePublicCache({ zoneId: 'zone1', token: 'jeton' }, fetcher as unknown as typeof fetch);
		expect(ok).toBe(true);
		const [url, init] = fetcher.mock.calls[0] as unknown as [string, RequestInit];
		expect(url).toBe('https://api.cloudflare.com/client/v4/zones/zone1/purge_cache');
		expect(init.body).toBe(JSON.stringify({ tags: [CACHE_TAG] }));
		expect(url).not.toContain('jeton');
	});

	it('signale un refus de Cloudflare', async () => {
		const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);
		const fetcher = vi.fn(async () => new Response('{}', { status: 403 }));
		expect(await purgePublicCache({ zoneId: 'z', token: 't' }, fetcher as unknown as typeof fetch)).toBe(false);
		expect(logged).toHaveBeenCalled();
		logged.mockRestore();
	});
});

describe('pages rangées dans la base du site', () => {
	const URL_TEXT = 'https://site.example/a-propos';
	const url = new URL(URL_TEXT);
	const store = () => memoryD1(['0054_page_cache.sql']);
	const rendered = (headers: Record<string, string> = {}) =>
		new Response('<h1>À propos</h1>', { headers: { 'content-type': 'text/html', 'x-frame-options': 'DENY', ...headers } });
	/** Laisse finir le rangement, lancé après la réponse. */
	const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 0));
	const rows = (db: ReturnType<typeof store>) => (db.raw.prepare('SELECT COUNT(*) AS n FROM page_cache').get() as { n: number }).n;

	it('rend la page une fois, puis la relit dans la base', async () => {
		const db = store();
		const first = await matchStoredPage(db, request(URL_TEXT), url, '1');
		expect(first).toEqual({ response: null, generation: 0 });

		const sent = storePublicPage(db, request(URL_TEXT), url, '1', first.generation, rendered({ 'server-timing': 'db;dur=1' }));
		expect(sent.headers.get('x-lf-cache')).toBe('MISS');
		expect(await sent.text()).toBe('<h1>À propos</h1>');
		await settle();

		const second = await matchStoredPage(db, request(URL_TEXT), url, '1');
		expect(second.response?.headers.get('x-lf-cache')).toBe('HIT');
		expect(second.response?.headers.get('content-type')).toBe('text/html');
		expect(second.response?.headers.get('x-frame-options')).toBe('DENY');
		expect(second.response?.headers.get('cache-control')).toBe('public, max-age=0, must-revalidate');
		expect(second.response?.headers.has('server-timing')).toBe(false);
		expect(await second.response?.text()).toBe('<h1>À propos</h1>');
	});

	it('ne relit pas la page d’un autre build', async () => {
		const db = store();
		storePublicPage(db, request(URL_TEXT), url, '1', 0, rendered());
		await settle();
		expect((await matchStoredPage(db, request(URL_TEXT), url, '2')).response).toBeNull();
	});

	it('ne lit ni ne range rien pour un membre connecté ou un aperçu', async () => {
		const db = store();
		storePublicPage(db, request(URL_TEXT), url, '1', 0, rendered());
		await settle();
		for (const cookie of ['better-auth.session_token=abc', 'lf_preview=jeton']) {
			const member = request(URL_TEXT, { headers: { cookie } });
			expect(await matchStoredPage(db, member, url, '1')).toEqual({ response: null, generation: null });
			const answer = rendered();
			expect(storePublicPage(db, member, url, '1', 0, answer)).toBe(answer);
		}
		await settle();
		expect(rows(db)).toBe(1);
	});

	it('ne range ni une erreur, ni une réponse qui pose un cookie, ni une page sans version lue', async () => {
		const db = store();
		const notFound = new Response('introuvable', { status: 404 });
		expect(storePublicPage(db, request(URL_TEXT), url, '1', 0, notFound)).toBe(notFound);
		const withCookie = rendered({ 'set-cookie': 'a=1' });
		expect(storePublicPage(db, request(URL_TEXT), url, '1', 0, withCookie)).toBe(withCookie);
		const noStore = rendered({ 'cache-control': 'private, no-store' });
		expect(storePublicPage(db, request(URL_TEXT), url, '1', 0, noStore)).toBe(noStore);
		const unread = rendered();
		expect(storePublicPage(db, request(URL_TEXT), url, '1', null, unread)).toBe(unread);
		await settle();
		expect(rows(db)).toBe(0);
	});

	it('rend la page comme avant quand la base n’a pas encore les tables', async () => {
		const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);
		const db = memoryD1([]);
		expect(await matchStoredPage(db, request(URL_TEXT), url, '1')).toEqual({ response: null, generation: null });
		expect(logged).toHaveBeenCalled();
		logged.mockRestore();
	});

	it('une écriture de contenu périme les pages rangées, pas l’enregistrement d’un brouillon', async () => {
		vi.useFakeTimers();
		try {
			const db = store();
			db.raw.exec('CREATE TABLE pages (id TEXT, status TEXT, content TEXT)');
			const watched = withPublicCachePurge(db);
			storePublicPage(db, request(URL_TEXT), url, '1', 0, rendered());
			await vi.advanceTimersByTimeAsync(0);

			await watched.prepare("UPDATE pages SET content = '{}' WHERE id = 'p1'").run();
			await vi.advanceTimersByTimeAsync(2000);
			expect((await matchStoredPage(db, request(URL_TEXT), url, '1')).response).not.toBeNull();

			await watched.prepare("UPDATE pages SET status = 'published' WHERE id = 'p1'").run();
			await vi.advanceTimersByTimeAsync(0);
			expect(await matchStoredPage(db, request(URL_TEXT), url, '1')).toEqual({ response: null, generation: 1 });

			// Une page rendue pendant la rafale d'écritures est périmée à son tour, un instant après.
			storePublicPage(db, request(URL_TEXT), url, '1', 1, rendered());
			await vi.advanceTimersByTimeAsync(2000);
			expect(await matchStoredPage(db, request(URL_TEXT), url, '1')).toEqual({ response: null, generation: 2 });
		} finally {
			vi.useRealTimers();
		}
	});

	it('préchauffe une page publiée après la fin de la rafale d’invalidation', async () => {
		vi.useFakeTimers();
		try {
			const calls: Array<{ url: string; headers: Record<string, string> }> = [];
			const fetcher = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
				calls.push({ url: String(input), headers: (init?.headers as Record<string, string>) ?? {} });
				return new Response('<html></html>', { status: 200 });
			}) as unknown as typeof fetch;
			schedulePublicCacheWarm('https://site.example/', '/contact', fetcher);
			await vi.advanceTimersByTimeAsync(1000);
			expect(calls).toHaveLength(0);
			await vi.advanceTimersByTimeAsync(1000);
			expect(calls).toEqual([{ url: 'https://site.example/contact', headers: { accept: 'text/html' } }]);
		} finally {
			vi.useRealTimers();
		}
	});

	it('range une 404 HTML 60 secondes quand cacheNotFound est activé et la périme à la publication', async () => {
		const db = store();
		db.raw.exec('CREATE TABLE pages (id TEXT, status TEXT, content TEXT)');
		const watched = withPublicCachePurge(db);
		const missingUrl = new URL('https://site.example/inexistante');
		const notFoundHtml = new Response('<h1>Introuvable</h1>', {
			status: 404,
			headers: { 'content-type': 'text/html; charset=utf-8' }
		});
		const start = 1_700_000_000_000;
		const sent = storePublicPage(db, request(missingUrl.href), missingUrl, '1', 0, notFoundHtml, start, {
			cacheNotFound: true
		});
		expect(sent.status).toBe(404);
		expect(sent.headers.get('x-lf-cache')).toBe('MISS');
		await settle();

		const hit = await matchStoredPage(db, request(missingUrl.href), missingUrl, '1', start + 30_000);
		expect(hit.response?.status).toBe(404);
		expect(hit.response?.headers.get('x-lf-cache')).toBe('HIT');
		expect(await hit.response?.text()).toBe('<h1>Introuvable</h1>');

		// Expirée au-delà de 60 secondes.
		const expired = await matchStoredPage(db, request(missingUrl.href), missingUrl, '1', start + 61_000);
		expect(expired.response).toBeNull();

		// Purgée immédiatement dès qu'une page est publiée.
		storePublicPage(db, request(missingUrl.href), missingUrl, '1', 0, new Response('<h1>404</h1>', { status: 404, headers: { 'content-type': 'text/html' } }), start, { cacheNotFound: true });
		await settle();
		await watched.prepare("UPDATE pages SET status = 'published' WHERE id = 'p1'").run();
		await settle();
		const afterPublish = await matchStoredPage(db, request(missingUrl.href), missingUrl, '1', start + 5_000);
		expect(afterPublish.response).toBeNull();
	});
});
