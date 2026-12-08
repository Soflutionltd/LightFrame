import { describe, expect, it } from 'vitest';
import { memoryD1 } from '../../test/memory-d1';
import { siteFieldScores } from './speed-field';

const SITE = 'site-1';
const RANGE = { from: '2026-11-01', to: '2026-11-28' };

type Vitals = { path: string; device: string | null; lcp?: number; inp?: number; cls?: number; fcp?: number; ttfb?: number; day?: string; site?: string };

function seed(rows: Vitals[]) {
	const db = memoryD1(['0011_analytics.sql']);
	const insert = db.raw.prepare(
		`INSERT INTO analytics_events (site_id, day, created_at, visitor, session, type, path, device, lcp, inp, cls, fcp, ttfb)
		 VALUES (?, ?, 0, 'v', 's', 'pageview', ?, ?, ?, ?, ?, ?, ?)`
	);
	for (const row of rows) {
		insert.run(row.site ?? SITE, row.day ?? '2026-11-10', row.path, row.device, row.lcp ?? null, row.inp ?? null, row.cls ?? null, row.fcp ?? null, row.ttfb ?? null);
	}
	return db;
}

/** `count` visites identiques, sauf le LCP qui va de `from` à `from + count - 1`. */
function visits(count: number, from: number, base: Omit<Vitals, 'lcp'>): Vitals[] {
	return Array.from({ length: count }, (_, index) => ({ ...base, lcp: from + index }));
}

describe('siteFieldScores', () => {
	it('note chaque appareil au 75e centile, tablette avec le mobile', async () => {
		const db = seed([
			...visits(30, 1000, { path: '/', device: 'mobile', fcp: 900, cls: 0.02, inp: 80, ttfb: 300 }),
			...visits(10, 1000, { path: '/contact', device: 'tablet', fcp: 900, cls: 0.02, inp: 80 }),
			...visits(5, 9000, { path: '/', device: 'desktop' })
		]);
		const { site, pages } = await siteFieldScores(db, SITE, RANGE);
		// 40 visites mobiles (téléphone et tablette) : 1000 à 1009 deux fois, puis 1010 à 1029.
		// Le 75e centile est la 30e valeur : 1019.
		expect(site.mobile.samples).toBe(40);
		expect(site.mobile.metrics.lcp?.p75).toBe(1019);
		expect(site.mobile.ttfb).toBe(300);
		expect(site.mobile.score).toBe(100);
		// Trop peu de visites sur ordinateur pour une note.
		expect(site.desktop).toMatchObject({ score: null, samples: 5 });
		expect(pages.get('/')?.mobile).toMatchObject({ samples: 30, score: 100 });
		expect(pages.get('/contact')?.mobile).toMatchObject({ samples: 10, score: null });
	});

	it('ignore les autres sites, la période passée et les visites sans appareil', async () => {
		const db = seed([
			...visits(25, 1000, { path: '/', device: 'mobile' }),
			...visits(25, 1000, { path: '/', device: 'mobile', site: 'other' }),
			...visits(25, 1000, { path: '/', device: 'mobile', day: '2026-10-01' }),
			...visits(25, 1000, { path: '/', device: null })
		]);
		const { site } = await siteFieldScores(db, SITE, RANGE);
		expect(site.mobile.samples).toBe(25);
		expect(site.mobile.missing).toEqual(['fcp', 'cls', 'inp']);
	});
});
