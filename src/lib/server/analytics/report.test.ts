import { readFileSync } from 'node:fs';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import { beforeEach, describe, expect, it } from 'vitest';
import type { D1Like } from '#lib/db/d1-adapter.js';
import { attribute, linkKind, parseUserAgent, sanitizeHref } from './classify';
import { analyticsReport, dimensionRows, parseFilters, realtimeReport, resolvePeriod, siteVitals, visitsOverview, vitalsCoverage } from './report';
import { compactAnalytics, recordEngagement, recordEvent, type AnalyticsEvent } from './store';

const SITE = 'site-1';
const HOST = 'galerie-exemple.fr';
const IPHONE =
	'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';
const ANDROID =
	'Mozilla/5.0 (Linux; Android 14; SM-S918B) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/26.0 Chrome/122.0.0.0 Mobile Safari/537.36';
const NOW = new Date('2026-10-28T10:00:00Z');

/** Base SQLite en mémoire derrière l'interface D1 utilisée par l'application. */
function memoryD1(): { db: D1Like; raw: DatabaseSync } {
	const raw = new DatabaseSync(':memory:');
	raw.exec(readFileSync('migrations/0011_analytics.sql', 'utf8'));
	raw.exec(readFileSync('migrations/0046_app_events.sql', 'utf8'));
	const db: D1Like = {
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
	return { db, raw };
}

function at(minutes: number): Date {
	return new Date(NOW.getTime() + minutes * 60_000);
}

function event(overrides: Partial<AnalyticsEvent> & Pick<AnalyticsEvent, 'visitor' | 'type' | 'path'>): AnalyticsEvent {
	const userAgent = overrides.visitor.startsWith('b') ? ANDROID : IPHONE;
	return {
		siteId: SITE,
		pageId: null,
		pageviewId: null,
		attribution: null,
		geo: overrides.visitor.startsWith('b')
			? { country: 'BE', region: 'Brussels', city: 'Brussels', hour: 11, weekday: 2 }
			: { country: 'FR', region: 'Corse', city: 'Calvi', hour: 11, weekday: 2 },
		agent: parseUserAgent(userAgent),
		screen: '393×852',
		language: 'fr-FR',
		target: null,
		goal: null,
		...overrides
	};
}

function pageview(visitor: string, path: string, referrer: string, pageviewId: string, query = '') {
	return event({
		visitor,
		type: 'pageview',
		path,
		pageviewId,
		attribution: attribute(new URL(`https://${HOST}${path}${query}`), referrer, HOST)
	});
}

function click(visitor: string, path: string, label: string, href: string) {
	const target = sanitizeHref(href, HOST);
	return event({
		visitor,
		type: 'click',
		path,
		screen: null,
		language: null,
		target: { blockId: 'b1', blockComponent: 'ContactBlock', label, href: target, linkKind: linkKind(target) }
	});
}

let db: D1Like;
let raw: DatabaseSync;

beforeEach(async () => {
	({ db, raw } = memoryD1());
	// Visiteur A : arrive de Google, voit deux pages, clique sur l'e-mail, envoie une demande.
	await recordEvent(db, pageview('a', '/', 'https://www.google.fr/', 'pv-a1'), at(0));
	await recordEngagement(db, {
		siteId: SITE,
		visitor: 'a',
		pageviewId: 'pv-a1',
		engagedMs: 15_000,
		scrollPct: 80,
		vitals: { lcp: 1800, inp: 120, cls: 0.02, fcp: 900, ttfb: 300 }
	});
	await recordEvent(db, pageview('a', '/oeuvres', `https://${HOST}/`, 'pv-a2'), at(1));
	await recordEvent(db, click('a', '/oeuvres', 'Écrire à [e-mail]', 'mailto:contact@galerie-exemple.fr'), at(2));
	await recordEvent(db, event({ visitor: 'a', type: 'conversion', path: '/oeuvres', goal: 'inquiry', screen: null, language: null, target: { blockId: null, blockComponent: null, label: 'artwork', href: null, linkKind: null } }), at(3));
	// Visiteur B : arrive d'une publication Facebook et repart aussitôt.
	await recordEvent(db, pageview('b', '/expo', 'https://l.facebook.com/', 'pv-b1', '?fbclid=x'), at(5));
	await recordEngagement(db, { siteId: SITE, visitor: 'b', pageviewId: 'pv-b1', engagedMs: 2_000, scrollPct: 10, vitals: { lcp: 5200 } });
	// Visiteur A revient 40 minutes plus tard : nouvelle visite, directe.
	await recordEvent(db, pageview('a', '/', '', 'pv-a3'), at(45));
});

const PERIOD = resolvePeriod('7d', '2026-10-28');

describe('visites et totaux', () => {
	it('découpe les visites et calcule rebond, engagement et conversions', async () => {
		const report = await analyticsReport(db, SITE, PERIOD, {}, at(60));
		expect(report.totals).toEqual({
			visitors: 2,
			sessions: 3,
			pageviews: 4,
			clicks: 1,
			conversions: 1,
			contacts: 1,
			bounces: 2,
			converting: 1,
			engagedMs: 17_000
		});
		expect(report.series).toHaveLength(7);
		expect(report.series.at(-1)?.label).toBe('2026-10-28');
		expect(report.previousTotals.sessions).toBe(0);
	});

	it('résume la semaine pour le tableau de bord', async () => {
		const overview = await visitsOverview(db, SITE, at(60));
		expect(overview.series).toHaveLength(7);
		expect(overview.series.at(-1)).toEqual({ day: '2026-10-28', visitors: 2 });
		expect(overview).toMatchObject({ visitors: 2, pageviews: 4, previousVisitors: 0 });
		expect(overview.topPages.map((row) => [row.key, row.pageviews])).toEqual([['/', 2], ['/expo', 1], ['/oeuvres', 1]]);
	});

	it('compte chaque visite dans l’heure où elle commence, et chaque visiteur une fois par jour', async () => {
		// La visite de 10 h 45 se poursuit à 11 h 10 ; A revient à 12 h 30.
		await recordEvent(db, pageview('a', '/expo', `https://${HOST}/`, 'pv-a4'), at(70));
		await recordEvent(db, pageview('a', '/', '', 'pv-a5'), at(150));
		const report = await analyticsReport(db, SITE, resolvePeriod('today', '2026-10-28'), {}, at(155));
		expect(report.series).toHaveLength(24);
		expect(report.series[10]).toMatchObject({ visitors: 2, sessions: 3, pageviews: 5, bounces: 1 });
		expect(report.series[11].sessions).toBe(0);
		expect(report.series[12]).toMatchObject({ visitors: 1, sessions: 1 });
		expect(report.totals).toMatchObject({ visitors: 2, sessions: 4, pageviews: 6, bounces: 2 });
	});

	it('place chaque visite une seule fois dans la carte des heures, à son début', async () => {
		const later = { country: 'FR', region: 'Corse', city: 'Calvi', hour: 12, weekday: 2 };
		await recordEvent(db, { ...pageview('a', '/expo', `https://${HOST}/`, 'pv-a4'), geo: later }, at(70));
		const report = await analyticsReport(db, SITE, PERIOD, {}, at(75));
		expect(report.heatmap).toEqual([{ weekday: 2, hour: 11, sessions: 3 }]);
	});

	it('attribue chaque visite à son canal, y compris le clic et la conversion', async () => {
		const channels = await dimensionRows(db, SITE, PERIOD.range, {}, 'channel');
		expect(channels.rows).toEqual(
			expect.arrayContaining([
				expect.objectContaining({ key: 'organic_search', sessions: 1, converting: 1, conversions: 1, bounces: 0 }),
				expect.objectContaining({ key: 'organic_social', sessions: 1, bounces: 1 }),
				expect.objectContaining({ key: 'direct', sessions: 1, bounces: 1 })
			])
		);
	});

	it('donne entrées, sorties, temps et défilement par page', async () => {
		const pages = await dimensionRows(db, SITE, PERIOD.range, {}, 'page');
		expect(pages.kind).toBe('page');
		const home = pages.rows.find((row) => row.key === '/');
		expect(home).toMatchObject({ pageviews: 2, entries: 2, exits: 1, avgEngagedMs: 15_000, avgScroll: 80 });
		expect(pages.rows.find((row) => row.key === '/oeuvres')).toMatchObject({ entries: 0, exits: 1 });
	});

	it('classe appareils, marques et versions', async () => {
		const brands = await dimensionRows(db, SITE, PERIOD.range, {}, 'model');
		expect(brands.rows.map((row) => row.key).sort()).toEqual(['Apple|iPhone', 'Samsung|SM-S918B']);
		const browsers = await dimensionRows(db, SITE, PERIOD.range, {}, 'browser_version');
		expect(browsers.rows.map((row) => row.key).sort()).toEqual(['Safari 18', 'Samsung Internet 26']);
	});

	it('liste contacts et conversions sans donnée personnelle', async () => {
		const contacts = await dimensionRows(db, SITE, PERIOD.range, {}, 'contact');
		expect(contacts.rows).toEqual([{ key: 'email|Écrire à [e-mail]', events: 1, visitors: 1, sessions: 1 }]);
		const goals = await dimensionRows(db, SITE, PERIOD.range, {}, 'goal');
		expect(goals.rows[0]).toMatchObject({ key: 'inquiry|artwork', events: 1 });
	});
});

describe('filtres', () => {
	it('restreint tout le rapport à une dimension de visite', async () => {
		const filters = parseFilters(new URLSearchParams('f_country=BE&f_inconnu=x'));
		expect(filters).toEqual({ country: 'BE' });
		const report = await analyticsReport(db, SITE, PERIOD, filters, at(60));
		expect(report.totals).toMatchObject({ sessions: 1, pageviews: 1, bounces: 1 });
	});

	it('garde clics et conversions sous un filtre d’écran ou de langue', async () => {
		const report = await analyticsReport(db, SITE, PERIOD, { screen: '393×852', language: 'fr-FR' }, at(60));
		expect(report.totals).toMatchObject({ sessions: 3, conversions: 1, contacts: 1 });
	});

	it('garde les visites qui ont vu une page donnée', async () => {
		const report = await analyticsReport(db, SITE, PERIOD, { page: '/oeuvres' }, at(60));
		expect(report.totals).toMatchObject({ sessions: 1, pageviews: 2, conversions: 1 });
	});

	it('garde les visites qui ont déclenché un clic donné', async () => {
		const clicks = await dimensionRows(db, SITE, PERIOD.range, {}, 'click');
		const key = clicks.rows[0].key;
		const parsed = parseFilters(new URLSearchParams({ f_click: key }));
		expect(parsed).toEqual({ click: key });
		const report = await analyticsReport(db, SITE, PERIOD, parsed, at(60));
		expect(report.totals).toMatchObject({ sessions: 1, pageviews: 2, clicks: 1, conversions: 1 });
	});

	it('garde les visites qui ont interagi avec un bloc donné', async () => {
		const blocks = await dimensionRows(db, SITE, PERIOD.range, {}, 'block');
		const key = blocks.rows[0].key;
		const parsed = parseFilters(new URLSearchParams({ f_block: key }));
		expect(parsed).toEqual({ block: key });
		const report = await analyticsReport(db, SITE, PERIOD, parsed, at(60));
		expect(report.totals).toMatchObject({ sessions: 1, pageviews: 2, clicks: 1, conversions: 1 });
	});
});

describe('performance, heures et temps réel', () => {
	it('calcule le 75e centile et la répartition des Core Web Vitals', async () => {
		const report = await analyticsReport(db, SITE, PERIOD, {}, at(60));
		const vitals = await siteVitals(db, SITE, PERIOD.range);
		const lcp = vitals.summary.find((vital) => vital.name === 'lcp');
		expect(lcp).toEqual({ name: 'lcp', p75: 5200, samples: 2, good: 1, needsImprovement: 0, poor: 1 });
		expect(report.heatmap).toEqual([{ weekday: 2, hour: 11, sessions: 3 }]);
	});

	it('couverture des mesures réelles : par navigateur, les pages vues qui ont fourni chaque mesure', async () => {
		const report = await analyticsReport(db, SITE, PERIOD, {}, at(60));
		const coverage = await vitalsCoverage(db, SITE, PERIOD.range);
		const total = (field: 'pageviews' | 'lcp' | 'inp' | 'cls') => coverage.reduce((sum, row) => sum + row[field], 0);
		expect(total('pageviews')).toBe(report.totals.pageviews);
		// Les deux mêmes mesures de LCP que le 75e centile ci-dessus.
		expect(total('lcp')).toBe(2);
		expect(coverage.every((row) => row.lcp <= row.pageviews && row.cls <= row.pageviews)).toBe(true);
		expect(new Set(coverage.map((row) => row.browser)).size).toBe(coverage.length);
		expect(await vitalsCoverage(db, 'autre-site', PERIOD.range)).toEqual([]);
	});

	it('compte les visiteurs actifs des 5 dernières minutes', async () => {
		const realtime = await realtimeReport(db, SITE, at(47));
		expect(realtime.visitors).toBe(1);
		expect(realtime.perMinute.reduce((sum, value) => sum + value, 0)).toBe(1);
		expect(realtime.perMinute[28]).toBe(1);
		expect(realtime.pages.map((row) => row.key)).toEqual(['/']);
		const earlier = await realtimeReport(db, SITE, at(20));
		expect(earlier.pages.map((row) => row.key).sort()).toEqual(['/', '/expo', '/oeuvres']);
	});

	it('refuse qu’un autre visiteur complète une page vue', async () => {
		await recordEngagement(db, { siteId: SITE, visitor: 'b', pageviewId: 'pv-a3', engagedMs: 600_000, scrollPct: 100, vitals: {} });
		const row = raw.prepare("SELECT engaged_ms FROM analytics_events WHERE pageview_id = 'pv-a3'").get() as { engaged_ms: number | null };
		expect(row.engaged_ms).toBeNull();
	});

	it('n’invente pas de temps quand seules les mesures de vitesse arrivent', async () => {
		await recordEngagement(db, { siteId: SITE, visitor: 'a', pageviewId: 'pv-a3', engagedMs: null, scrollPct: null, vitals: { ttfb: 300 } });
		const row = raw.prepare("SELECT engaged_ms, scroll_pct, ttfb FROM analytics_events WHERE pageview_id = 'pv-a3'").get();
		expect(row).toEqual({ engaged_ms: null, scroll_pct: null, ttfb: 300 });
		await recordEngagement(db, { siteId: SITE, visitor: 'a', pageviewId: 'pv-a3', engagedMs: 4_000, scrollPct: 30, vitals: {} });
		await recordEngagement(db, { siteId: SITE, visitor: 'a', pageviewId: 'pv-a3', engagedMs: 3_000, scrollPct: null, vitals: {} });
		const after = raw.prepare("SELECT engaged_ms, scroll_pct FROM analytics_events WHERE pageview_id = 'pv-a3'").get();
		expect(after).toEqual({ engaged_ms: 4_000, scroll_pct: 30 });
	});
});

describe('périodes et compactage', () => {
	it('résout les périodes et leur période précédente', () => {
		expect(resolvePeriod('today', '2026-10-28')).toMatchObject({ granularity: 'hour', previousRange: { from: '2026-10-27', to: '2026-10-27' } });
		expect(resolvePeriod('12m', '2026-10-28').granularity).toBe('month');
		expect(resolvePeriod('custom', '2026-10-28', { from: '2026-10-10', to: '2027-01-01' }).range).toEqual({ from: '2026-10-10', to: '2026-10-28' });
		expect(resolvePeriod('custom', '2026-10-28', { from: 'x', to: null }).period).toBe('30d');
	});

	it('totalise puis supprime le détail de plus de 13 mois', async () => {
		raw.exec(`UPDATE analytics_events SET day = '2025-09-01' WHERE visitor = 'b'`);
		await compactAnalytics(db, '2026-10-28');
		expect(raw.prepare("SELECT COUNT(*) AS n FROM analytics_events WHERE visitor = 'b'").get()).toEqual({ n: 0 });
		expect(raw.prepare('SELECT sessions, pageviews, bounces FROM analytics_daily').get()).toEqual({ sessions: 1, pageviews: 1, bounces: 1 });
	});
});
