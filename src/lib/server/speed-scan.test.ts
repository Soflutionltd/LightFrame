import { readFileSync } from 'node:fs';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import { describe, expect, it, vi } from 'vitest';
import type { D1Like } from '#lib/db/d1-adapter.js';
import { SpeedScanError, brokenInternalLinks, pageSpeedScan, pruneSpeedScans, saveSpeedScan, scanOrigin, scanPage, scanSitePages, siteContext, siteSpeedScans } from './speed-scan';

vi.mock('#lib/db/server.js', () => ({ getServerD1: vi.fn(), getServerDb: vi.fn() }));
vi.mock('#lib/server/site-loader.js', () => ({ isSiteInstance: vi.fn() }));

const SITE = 'site-1';
const ORIGIN = 'https://www.example.com';

function memoryD1(): D1Like {
	const raw = new DatabaseSync(':memory:');
	raw.exec(readFileSync('migrations/0041_speed_scans.sql', 'utf8'));
	raw.exec(readFileSync('migrations/0051_speed_scan_checks.sql', 'utf8'));
	raw.exec(readFileSync('migrations/0053_seo_audit.sql', 'utf8'));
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

describe('contrôles Accessibilité, Bonnes pratiques et SEO', () => {
	const PAGE_HTML = '<!DOCTYPE html><html lang="fr"><head><meta charset="utf-8"><title>Accueil</title><meta name="description" content="d"></head><body><main><h1>Accueil</h1></main></body></html>';

	function site(routes: Record<string, () => Response>): typeof fetch {
		return (async (url: string) => {
			const route = routes[url];
			if (!route) throw new TypeError(`inattendu : ${url}`);
			return route();
		}) as unknown as typeof fetch;
	}

	it('lit le robots.txt et la redirection de http une fois par lot, et enregistre les contrôles', async () => {
		const db = memoryD1();
		const calls: string[] = [];
		const routes: Record<string, () => Response> = {
			[`${ORIGIN}/robots.txt`]: () => new Response('User-agent: *\nDisallow: /prive', { headers: { 'content-type': 'text/plain' } }),
			'http://www.example.com/': () => new Response(null, { status: 301, headers: { location: `${ORIGIN}/` } }),
			[`${ORIGIN}/`]: () => html(PAGE_HTML),
			[`${ORIGIN}/prive`]: () => new Response(PAGE_HTML, { headers: { 'content-type': 'text/html', 'x-robots-tag': 'noarchive' } })
		};
		const fetchFn = (async (url: string, init?: RequestInit) => {
			calls.push(url);
			return site(routes)(url, init);
		}) as unknown as typeof fetch;
		await scanSitePages({ db, siteId: SITE, origin: ORIGIN, paths: ['/', '/prive'], fetchFn });
		expect(calls.filter((url) => url.endsWith('/robots.txt'))).toHaveLength(1);
		const scans = await siteSpeedScans(db, SITE);
		const failed = (path: string) => scans.get(path)?.checks?.filter((check) => !check.passed).map((check) => check.id);
		expect(failed('/')).toEqual([]);
		expect(failed('/prive')).toEqual(['is-crawlable']);
		expect(scans.get('/')?.checks?.find((check) => check.id === 'redirects-http')?.passed).toBe(true);
	});

	it('contexte du site : robots.txt absent, en erreur ou injoignable ; site local sans version https', async () => {
		const missing = await siteContext(ORIGIN, site({ [`${ORIGIN}/robots.txt`]: () => new Response('', { status: 404 }), 'http://www.example.com/': () => html('') }));
		expect(missing).toEqual({ robots: { status: 404, content: '' }, httpRedirects: false });
		const broken = await siteContext(ORIGIN, site({}));
		expect(broken).toEqual({ robots: null, httpRedirects: null });
		const local = await siteContext('http://localhost:5173', site({ 'http://localhost:5173/robots.txt': () => new Response('User-agent: *') }));
		expect(local).toEqual({ robots: { status: 200, content: 'User-agent: *' }, httpRedirects: null });
	});

	it('un diagnostic d’avant les contrôles se relit sans eux', async () => {
		const db = memoryD1();
		await db
			.prepare(`INSERT INTO speed_scans (site_id, path, html_bytes, images, scripts, stylesheets, issue_count, issues, scanned_at) VALUES (?, '/', 10, 0, 0, 0, 0, '[]', '2026-11-01T00:00:00.000Z')`)
			.bind(SITE)
			.run();
		expect((await pageSpeedScan(db, SITE, '/'))?.checks).toBeNull();
	});
});

describe('audit SEO de la page', () => {
	const PAGE = `<!DOCTYPE html><html lang="fr"><head><title>Galerie</title><link rel="icon" href="/i.png"></head>
		<body><h1>Galerie</h1><h1>Encore</h1><img src="/d.webp" role="presentation" alt="Décor">
		<video src="/v.mp4" autoplay></video><a href="/contact">Contact</a><a href="/ancien">Ancien</a></body></html>`;

	function site(pages: Record<string, Response | (() => Response)>): typeof fetch {
		return (async (url: string) => {
			const answer = pages[new URL(url).pathname];
			if (answer) return typeof answer === 'function' ? answer() : answer.clone();
			return new Response('introuvable', { status: 404, headers: { 'content-type': 'text/html' } });
		}) as unknown as typeof fetch;
	}

	it('relève les défauts du moteur et ceux du CMS, et garde les faits comparés entre pages', async () => {
		const scan = await scanPage({ origin: ORIGIN, path: '/galerie', fetchFn: site({ '/galerie': html(PAGE) }) });
		const rules = scan.seo?.issues.map((issue) => issue.rule) ?? [];
		expect(rules).toEqual(expect.arrayContaining(['h1-multiple', 'description-missing', 'jsonld-absent', 'image-decorative-alt', 'video-autoplay-uncontrolled']));
		expect(scan.seo).toMatchObject({ hasIcon: true, brokenLinks: null, facts: { title: 'Galerie', links: ['/contact', '/ancien'] } });
	});

	it('avec les chemins publiés, vérifie les autres liens internes et ne garde que ceux qui répondent 404', async () => {
		const db = memoryD1();
		const fetchFn = site({ '/galerie': html(PAGE) });
		await scanSitePages({ db, siteId: SITE, origin: ORIGIN, paths: ['/galerie'], fetchFn, knownPaths: ['/galerie', '/contact'] });
		expect((await pageSpeedScan(db, SITE, '/galerie'))?.seo?.brokenLinks).toEqual(['/ancien']);
		// Relue seule (après une publication), la page garde la dernière vérification de ses liens.
		await scanSitePages({ db, siteId: SITE, origin: ORIGIN, paths: ['/galerie'], fetchFn });
		expect((await pageSpeedScan(db, SITE, '/galerie'))?.seo?.brokenLinks).toEqual(['/ancien']);
	});

	it('ne vérifie ni les fichiers, ni les chemins connus, et une erreur réseau ne prouve rien', async () => {
		const fetchFn = vi.fn(async () => {
			throw new TypeError('réseau');
		});
		expect(await brokenInternalLinks(['/plan.pdf', '/connu', '/x'], new Set(['/connu']), ORIGIN, fetchFn as unknown as typeof fetch)).toEqual([]);
		expect(fetchFn).toHaveBeenCalledTimes(1);
	});

	it('ne lit jamais un autre domaine, même par un chemin qui commence par //', async () => {
		const fetchFn = vi.fn(async () => new Response('', { status: 404 }));
		expect(await brokenInternalLinks(['//autre.example/x', '/absent'], new Set(), ORIGIN, fetchFn as unknown as typeof fetch)).toEqual(['/absent']);
		expect(fetchFn).toHaveBeenCalledTimes(1);
		expect(String((fetchFn.mock.calls[0] as unknown[])[0])).toBe(new URL('/absent', ORIGIN).href);
	});
});
