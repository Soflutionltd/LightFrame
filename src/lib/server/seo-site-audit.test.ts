import { readFileSync } from 'node:fs';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import { describe, expect, it, vi } from 'vitest';
import type { D1Like } from '#lib/db/d1-adapter.js';
import type { PageSeoScan } from '#lib/types/seo-audit.js';
import type { SpeedScan } from '#lib/types/speed.js';
import { saveSpeedScan } from './speed-scan';
import { fetchSiteChecks, fixFieldOf, loadSiteChecks, saveSiteChecks, siteSeoAudit, type SeoAuditTarget } from './seo-site-audit';

vi.mock('#lib/db/server.js', () => ({ getServerD1: vi.fn(), getServerDb: vi.fn() }));
vi.mock('#lib/server/site-loader.js', () => ({ isSiteInstance: vi.fn() }));

const SITE = 'site-1';
const ORIGIN = 'https://www.example.com';

function memoryD1(): D1Like {
	const raw = new DatabaseSync(':memory:');
	for (const file of ['0041_speed_scans', '0051_speed_scan_checks', '0053_seo_audit']) raw.exec(readFileSync(`migrations/${file}.sql`, 'utf8'));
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

function answer(status: number, body = ''): Response {
	return new Response(body, { status });
}

describe('fetchSiteChecks', () => {
	it('plan du site lu, robots.txt absent, adresse inventée qui répond 200 au lieu de 404', async () => {
		const fetchFn = (async (url: string) => {
			const path = new URL(url).pathname;
			if (path === '/sitemap.xml') return answer(200, `<urlset><url><loc>${ORIGIN}/</loc></url><url><loc>${ORIGIN}/contact/</loc></url><url><loc>https://ailleurs.example/x</loc></url></urlset>`);
			if (path === '/robots.txt') return answer(404);
			return answer(200, '<p>Accueil</p>');
		}) as unknown as typeof fetch;
		const fetched = await fetchSiteChecks(ORIGIN, fetchFn);
		expect(fetched.sitemapPaths).toEqual(['/', '/contact']);
		expect(fetched.checks).toEqual([
			{ id: 'sitemap', passed: true, detail: '2' },
			{ id: 'robots-txt', passed: false, detail: 'HTTP 404' },
			{ id: 'not-found-page', passed: false, detail: 'HTTP 200' }
		]);
	});

	it('site injoignable : aucun verdict plutôt qu’un faux échec', async () => {
		const fetchFn = (async () => {
			throw new TypeError('réseau');
		}) as unknown as typeof fetch;
		const fetched = await fetchSiteChecks(ORIGIN, fetchFn);
		expect(fetched.checks.map((check) => check.passed)).toEqual([null, null, null]);
	});
});

function seoScan(path: string, seo: Partial<PageSeoScan> & { title: string; links?: string[] }): SpeedScan {
	return {
		path,
		scannedAt: '2026-12-07T10:00:00.000Z',
		htmlBytes: 100,
		images: 0,
		scripts: 0,
		stylesheets: 0,
		issues: [],
		checks: null,
		seo: {
			facts: { title: seo.title, description: '', canonicalPath: path, noindex: false, links: seo.links ?? [], alternates: [] },
			issues: seo.issues ?? [],
			hasIcon: seo.hasIcon ?? false,
			brokenLinks: seo.brokenLinks ?? null
		}
	};
}

const TARGETS: SeoAuditTarget[] = [
	{ path: '/', label: 'Accueil', kind: 'page', editId: 'p1', seo: { title: '', description: '' } },
	{ path: '/contact', label: 'Contact', kind: 'page', editId: 'p2', seo: { title: 'Contact', description: '' } },
	{ path: '/oeuvres/vague', label: 'Vague', kind: 'artwork', editId: 'a1', seo: null },
	{ path: '/a-propos', label: 'À propos', kind: 'page', editId: 'p3', seo: { title: '', description: '' } }
];

describe('siteSeoAudit', () => {
	it('réunit les pages lues, applique les règles de site et les contrôles du site', async () => {
		const db = memoryD1();
		await saveSpeedScan(db, SITE, seoScan('/', { title: 'Galerie', links: ['/contact', '/oeuvres/vague', '/ancien'], brokenLinks: ['/ancien'] }));
		await saveSpeedScan(db, SITE, seoScan('/contact', { title: 'Galerie', hasIcon: true, issues: [{ rule: 'description-missing', count: null, items: [] }] }));
		await saveSpeedScan(db, SITE, seoScan('/oeuvres/vague', { title: 'Galerie' }));
		await saveSiteChecks(db, SITE, { checks: [{ id: 'sitemap', passed: true, detail: '2' }], sitemapPaths: ['/', '/contact'] }, new Date('2026-12-07T09:00:00Z'));

		const audit = await siteSeoAudit({ db, site: { id: SITE, favicon_url: undefined, seo_defaults: {} }, targets: TARGETS });
		expect(audit.unscanned).toBe(1);
		expect(audit.siteCheckedAt).toBe('2026-12-07T09:00:00.000Z');

		const home = audit.pages.find((page) => page.path === '/');
		expect(home?.issues.find((issue) => issue.rule === 'link-broken')).toMatchObject({ level: 'error', items: ['/ancien'], fix: null });
		const contact = audit.pages.find((page) => page.path === '/contact');
		expect(contact?.issues.find((issue) => issue.rule === 'title-duplicate')).toMatchObject({ fix: 'title', items: ['/', '/oeuvres/vague'] });
		expect(contact?.issues.find((issue) => issue.rule === 'description-missing')).toMatchObject({ fix: 'description' });
		// Une œuvre se corrige dans son éditeur : pas de bouton « Corriger ».
		const artwork = audit.pages.find((page) => page.path === '/oeuvres/vague');
		expect(artwork?.issues.find((issue) => issue.rule === 'title-duplicate')?.fix).toBeNull();
		expect(artwork?.issues.map((issue) => issue.rule)).toContain('sitemap-missing');

		expect(audit.site).toEqual([
			{ id: 'sitemap', passed: true, detail: '2' },
			{ id: 'robots-txt', passed: null, detail: null },
			{ id: 'favicon', passed: true, detail: null },
			{ id: 'not-found-page', passed: null, detail: null },
			{ id: 'share-image', passed: false, detail: null }
		]);
		expect(audit.totals.error).toBeGreaterThan(0);
		// Les pages les plus en défaut d'abord.
		expect(audit.pages[0].path).toBe('/');
		expect(await loadSiteChecks(db, 'autre-site')).toBeNull();
	});

	it('site jamais analysé : aucune page, contrôles sans verdict sauf ceux tirés des réglages', async () => {
		const audit = await siteSeoAudit({ db: memoryD1(), site: { id: SITE, favicon_url: '/f.png', seo_defaults: { image: '/og.jpg' } }, targets: TARGETS });
		expect(audit.pages).toEqual([]);
		expect(audit.unscanned).toBe(4);
		expect(audit.site.find((check) => check.id === 'favicon')?.passed).toBe(true);
		expect(audit.site.find((check) => check.id === 'share-image')?.passed).toBe(true);
	});
});

describe('fixFieldOf', () => {
	it('seuls le titre et la description d’une page se corrigent en un clic', () => {
		expect(fixFieldOf('title-long', 'page')).toBe('title');
		expect(fixFieldOf('description-duplicate', 'page')).toBe('description');
		expect(fixFieldOf('h1-multiple', 'page')).toBeNull();
		expect(fixFieldOf('title-long', 'artwork')).toBeNull();
	});
});
