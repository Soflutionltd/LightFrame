import { readFileSync } from 'node:fs';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import { describe, expect, it, vi } from 'vitest';
import type { D1Like } from '#lib/db/d1-adapter.js';
import { SpeedScanError, pageSpeedScan, pruneSpeedScans, saveSpeedScan, scanOrigin, scanPage, scanSitePages, siteSpeedScans } from './speed-scan';

vi.mock('#lib/db/server.js', () => ({ getServerD1: vi.fn(), getServerDb: vi.fn() }));
vi.mock('#lib/server/site-loader.js', () => ({ isSiteInstance: vi.fn() }));

const SITE = 'site-1';
const ORIGIN = 'https://www.example.com';

function memoryD1(): D1Like {
	const raw = new DatabaseSync(':memory:');
	raw.exec(readFileSync('migrations/0041_speed_scans.sql', 'utf8'));
	return {
		prepare(query: string) {
			const statement = (values: unknown[]) => ({
				bind: (...next: unknown[]) => statement(next),
				first: async <T>() => (raw.prepare(query).get(...(values as SQLInputValue[])) as T | undefined) ?? null,
				all: async <T>() => ({ results: raw.prepare(query).all(...(values as SQLInputValue[])) as T[] }),
				run: async () => raw.prepare(query).run(...(values as SQLInputValue[]))
			});
			return statement([]);
		}
	};
}

function html(body: string): Response {
	return new Response(body, { headers: { 'content-type': 'text/html; charset=utf-8' } });
}

describe('scanPage', () => {
	it('lit la page publique sans session et y applique les règles', async () => {
		const fetchFn = vi.fn(async (_url: string, _init?: RequestInit) => html('<img src="/a.jpg" alt="Photo">'));
		const scan = await scanPage({ origin: ORIGIN, path: '/galerie', fetchFn: fetchFn as unknown as typeof fetch, now: new Date('2026-11-30T10:00:00Z') });
		expect(fetchFn.mock.calls[0][0]).toBe(`${ORIGIN}/galerie`);
		expect(fetchFn.mock.calls[0][1]).toMatchObject({ credentials: 'omit' });
		expect(scan).toMatchObject({ path: '/galerie', scannedAt: '2026-11-30T10:00:00.000Z', images: 1 });
		expect(scan.issues.map((issue) => issue.rule)).toEqual(['image-unsized', 'image-legacy-format']);
		expect(scan.issues[0].resources).toEqual([{ url: `${ORIGIN}/a.jpg`, label: 'Photo' }]);
	});

	it.each([
		[async () => new Response('non', { status: 404, headers: { 'content-type': 'text/html' } }), 'unreachable'],
		[async () => Response.json({}), 'not_html'],
		[async () => html('x'.repeat(3_000_001)), 'too_large'],
		[
			async () => {
				throw new TypeError('réseau');
			},
			'unreachable'
		]
	])('refuse une page illisible (%#)', async (fetchFn, code) => {
		const failure = await scanPage({ origin: ORIGIN, path: '/', fetchFn: fetchFn as unknown as typeof fetch }).catch((cause: unknown) => cause);
		expect(failure).toBeInstanceOf(SpeedScanError);
		expect((failure as SpeedScanError).code).toBe(code);
	});
});

describe('adresse relue', () => {
	it('le CMS se relit à l’adresse de la requête ; un domaine personnalisé seulement s’il est public', () => {
		expect(scanOrigin({ custom_domain: undefined }, 'http://localhost:5173')).toBe('http://localhost:5173');
		expect(scanOrigin({ custom_domain: 'www.example.com' }, 'https://admin.example.net')).toBe('https://www.example.com');
		expect(scanOrigin({ custom_domain: 'localhost' }, 'https://admin.example.net')).toBeNull();
		expect(scanOrigin({ custom_domain: '10.0.0.8' }, 'https://admin.example.net')).toBeNull();
		expect(scanOrigin({ custom_domain: 'intranet.local' }, 'https://admin.example.net')).toBeNull();
	});

	function redirected(to: string, body: string): typeof fetch {
		return (async () => {
			const response = new Response(body, { headers: { 'content-type': 'text/html' } });
			Object.defineProperty(response, 'url', { value: to });
			return response;
		}) as unknown as typeof fetch;
	}

	it('après une redirection vers www, les adresses relatives et les scripts du site sont lus depuis l’adresse finale', async () => {
		const body = '<script src="app.js" async></script><script src="https://example.com/x.js" async></script><img src="a.webp" width="1" height="1">';
		const scan = await scanPage({ origin: 'https://example.com', path: '/fr/page', fetchFn: redirected('https://www.example.com/fr/page/', body) });
		expect(scan.issues).toEqual([]);
		const unsized = await scanPage({ origin: 'https://example.com', path: '/fr/page', fetchFn: redirected('https://www.example.com/fr/page/', '<img src="a.webp">') });
		expect(unsized.issues[0].resources[0].url).toBe('https://www.example.com/fr/page/a.webp');
	});

	it('refuse une page qui renvoie vers un autre domaine', async () => {
		const failure = await scanPage({ origin: ORIGIN, path: '/', fetchFn: redirected('https://ailleurs.example.net/', '<p>ok</p>') }).catch((cause: unknown) => cause);
		expect((failure as SpeedScanError).code).toBe('unreachable');
	});

	it('refuse une page annoncée trop lourde sans la lire', async () => {
		const text = vi.fn(async () => '');
		const response = { ok: true, url: '', headers: new Headers({ 'content-type': 'text/html', 'content-length': '3000001' }), text };
		const failure = await scanPage({ origin: ORIGIN, path: '/', fetchFn: (async () => response) as unknown as typeof fetch }).catch((cause: unknown) => cause);
		expect((failure as SpeedScanError).code).toBe('too_large');
		expect(text).not.toHaveBeenCalled();
	});
});

describe('enregistrement', () => {
	it('une ligne par page, remplacée à la nouvelle analyse', async () => {
		const db = memoryD1();
		const first = await scanPage({ origin: ORIGIN, path: '/', fetchFn: (async () => html('<img src="/a.jpg">')) as unknown as typeof fetch, now: new Date('2026-11-30T10:00:00Z') });
		await saveSpeedScan(db, SITE, first);
		expect((await siteSpeedScans(db, SITE)).get('/')).toEqual(first);
		expect(await pageSpeedScan(db, SITE, '/')).toEqual(first);
		expect(await pageSpeedScan(db, SITE, '/inconnue')).toBeNull();

		const fixed = await scanPage({ origin: ORIGIN, path: '/', fetchFn: (async () => html('<p>Sans image</p>')) as unknown as typeof fetch, now: new Date('2026-11-30T11:00:00Z') });
		await saveSpeedScan(db, SITE, fixed);
		const scans = await siteSpeedScans(db, SITE);
		expect(scans.size).toBe(1);
		expect(scans.get('/')).toMatchObject({ issues: [], scannedAt: '2026-11-30T11:00:00.000Z' });
		expect(await siteSpeedScans(db, 'autre-site')).toEqual(new Map());
	});

	it('analyse tout le site, l’échec d’une page n’empêche pas les autres', async () => {
		const db = memoryD1();
		const fetchFn = (async (url: string) => (url.endsWith('/cassee') ? new Response('', { status: 500 }) : html('<p>ok</p>'))) as unknown as typeof fetch;
		const paths = ['/', '/a', '/b', '/cassee', '/c', '/d'];
		const outcome = await scanSitePages({ db, siteId: SITE, origin: ORIGIN, paths, fetchFn });
		expect(outcome).toEqual({ scanned: 5, failed: [{ path: '/cassee', code: 'unreachable' }] });
		expect([...(await siteSpeedScans(db, SITE)).keys()].sort()).toEqual(['/', '/a', '/b', '/c', '/d']);
		expect(await scanSitePages({ db, siteId: SITE, origin: ORIGIN, paths: [], fetchFn })).toEqual({ scanned: 0, failed: [] });
	});

	it('oublie les pages qui ne sont plus publiées', async () => {
		const db = memoryD1();
		const fetchFn = (async () => html('<p>ok</p>')) as unknown as typeof fetch;
		await scanSitePages({ db, siteId: SITE, origin: ORIGIN, paths: ['/', '/retiree'], fetchFn });
		await scanSitePages({ db, siteId: 'autre-site', origin: ORIGIN, paths: ['/retiree'], fetchFn });
		await pruneSpeedScans(db, SITE, ['/']);
		expect([...(await siteSpeedScans(db, SITE)).keys()]).toEqual(['/']);
		expect((await siteSpeedScans(db, 'autre-site')).size).toBe(1);
	});
});
