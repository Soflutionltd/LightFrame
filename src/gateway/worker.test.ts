import { describe, expect, it, vi } from 'vitest';
import { memoryD1 } from '../test/memory-d1';
import { writeStoredPage } from '#lib/server/page-store.js';
import gateway, { type GatewayEnv } from './worker.js';

/** Liaison de service factice : répond avec son nom et garde la requête reçue. */
function fakeFetcher(name: string, received: Request[]): Fetcher {
	return {
		fetch: async (input: RequestInfo | URL) => {
			received.push(input as Request);
			return new Response(name);
		}
	} as unknown as Fetcher;
}

function setup(extra: Partial<GatewayEnv> = {}) {
	const pages: Request[] = [];
	const app: Request[] = [];
	const env: GatewayEnv = { PAGES: fakeFetcher('pages', pages), APP: fakeFetcher('app', app), ...extra };
	// Une requête de test n'a pas les propriétés `cf` qu'ajoute Cloudflare à l'arrivée.
	const call = (request: Request) => gateway.fetch(request as Parameters<typeof gateway.fetch>[0], env);
	return { pages, app, call };
}

describe("Worker d'aiguillage", () => {
	it('transmet la requête intacte au Worker choisi', async () => {
		const { pages, app, call } = setup();
		const visit = new Request('https://exemple.test/contact', { headers: { 'cf-connecting-ip': '203.0.113.9' } });
		expect(await (await call(visit)).text()).toBe('pages');
		expect(pages[0]).toBe(visit);
		expect(app).toHaveLength(0);
	});

	it("envoie un formulaire à l'application avec son contenu", async () => {
		const { pages, app, call } = setup();
		const form = new Request('https://exemple.test/contact', { method: 'POST', body: 'nom=Ana' });
		expect(await (await call(form)).text()).toBe('app');
		expect(await app[0].text()).toBe('nom=Ana');
		expect(pages).toHaveLength(0);
	});

	it('sert directement une page HTML depuis page_cache D1 sans réveiller PAGES', async () => {
		const db = memoryD1(['0054_page_cache.sql']);
		await writeStoredPage(db, {
			key: 'https://exemple.test/a-propos?__lf=v1.9.0-abc',
			generation: 0,
			headers: [
				['content-type', 'text/html; charset=utf-8'],
				['x-frame-options', 'DENY']
			],
			body: '<!doctype html><h1>À propos</h1>',
			expiresAt: Date.now() + 60_000
		});
		const { pages, app, call } = setup({ AUTH_DB: db, LF_BUILD_ID: 'v1.9.0-abc' });
		const visit = new Request('https://exemple.test/a-propos', { headers: { accept: 'text/html' } });
		const res = await call(visit);
		expect(res.status).toBe(200);
		expect(await res.text()).toBe('<!doctype html><h1>À propos</h1>');
		expect(res.headers.get('x-lf-cache')).toBe('HIT');
		expect(res.headers.get('x-lf-edge')).toBe('gateway');
		expect(res.headers.get('cache-control')).toBe('public, max-age=0, must-revalidate');
		expect(pages).toHaveLength(0);
		expect(app).toHaveLength(0);
	});

	it('délègue à PAGES en cas de cache MISS, de build différent, de requête non-HTML ou avec session', async () => {
		const db = memoryD1(['0054_page_cache.sql']);
		await writeStoredPage(db, {
			key: 'https://exemple.test/a-propos?__lf=v1.9.0-old',
			generation: 0,
			headers: [['content-type', 'text/html']],
			body: '<h1>Ancien</h1>',
			expiresAt: Date.now() + 60_000
		});
		const { pages, app, call } = setup({ AUTH_DB: db, LF_BUILD_ID: 'v1.9.0-new' });

		expect(await (await call(new Request('https://exemple.test/a-propos', { headers: { accept: 'text/html' } }))).text()).toBe('pages');
		expect(await (await call(new Request('https://exemple.test/a-propos?q=1', { headers: { accept: 'text/html' } }))).text()).toBe('pages');
		expect(await (await call(new Request('https://exemple.test/_app/version.json', { headers: { accept: 'application/json' } }))).text()).toBe('pages');
		expect(pages).toHaveLength(3);

		const authed = new Request('https://exemple.test/a-propos', {
			headers: { accept: 'text/html', cookie: 'better-auth.session_token=xyz' }
		});
		expect(await (await call(authed)).text()).toBe('app');
		expect(app).toHaveLength(1);
	});

	it('se replie sur PAGES si la table page_cache n’existe pas encore', async () => {
		const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);
		const db = memoryD1([]);
		const { pages, call } = setup({ AUTH_DB: db, LF_BUILD_ID: 'v1.9.0-abc' });
		const res = await call(new Request('https://exemple.test/', { headers: { accept: 'text/html' } }));
		expect(await res.text()).toBe('pages');
		expect(pages).toHaveLength(1);
		expect(logged).toHaveBeenCalled();
		logged.mockRestore();
	});
});
