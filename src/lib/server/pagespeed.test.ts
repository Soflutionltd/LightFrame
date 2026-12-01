import { readFileSync } from 'node:fs';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import { describe, expect, it, vi } from 'vitest';
import type { D1Like } from '#lib/db/d1-adapter.js';
import type { SpeedDetail } from '#lib/types/speed.js';
import {
	MAX_PINNED,
	addSpeedPass,
	analyzeSpeed,
	externalSpeedPaths,
	latestSpeedAudits,
	latestSpeedSummaries,
	mainSpeedPaths,
	measuredSpeedPaths,
	pageSpeedKey,
	parseLighthouse,
	pinSpeedAudits,
	pinnedSpeedAudits,
	pinnedSpeedPaths,
	processSpeedQueue,
	queueSpeedAudits,
	readSpeedReport,
	reserveExternalSpeed,
	runPageSpeed,
	saveSpeedAudit,
	snapshotSpeedAudits,
	speedHistory,
	speedMediaIndex,
	speedSnapshots,
	speedQueueSize,
	unpinSpeedAudit,
	type ParsedSpeed,
	type SpeedReportStore,
	type SpeedRun
} from './pagespeed';

vi.mock('#lib/db/server.js', () => ({ getServerD1: vi.fn(), getServerDb: vi.fn() }));
vi.mock('#lib/server/site-loader.js', () => ({ isSiteInstance: vi.fn() }));

const SITE = 'site-1';

function memoryD1(): D1Like {
	const raw = new DatabaseSync(':memory:');
	raw.exec(readFileSync('migrations/0014_speed_audits.sql', 'utf8'));
	raw.exec(readFileSync('migrations/0040_speed_passes.sql', 'utf8'));
	raw.exec('CREATE TABLE media (id TEXT PRIMARY KEY, site_id TEXT NOT NULL, filename TEXT NOT NULL, original_name TEXT NOT NULL, url TEXT NOT NULL, type TEXT NOT NULL, size INTEGER NOT NULL)');
	return {
		prepare(query: string) {
			// Comme D1 en production : un motif LIKE de plus de 50 octets est refusé.
			const guard = (values: unknown[]) => {
				if (!/\bLIKE\b/i.test(query)) return;
				for (const value of values) {
					if (typeof value === 'string' && new TextEncoder().encode(value).length > 50) throw new Error('LIKE or GLOB pattern too complex');
				}
			};
			const statement = (values: unknown[]) => ({
				bind: (...next: unknown[]) => statement(next),
				first: async <T>() => {
					guard(values);
					return (raw.prepare(query).get(...(values as SQLInputValue[])) as T | undefined) ?? null;
				},
				all: async <T>() => {
					guard(values);
					return { results: raw.prepare(query).all(...(values as SQLInputValue[])) as T[] };
				},
				run: async () => {
					guard(values);
					return raw.prepare(query).run(...(values as SQLInputValue[]));
				}
			});
			return statement([]);
		}
	};
}

/** Extrait réduit d'un `lighthouseResult` de PageSpeed Insights v5 (Lighthouse 12). */
function lighthouseFixture(fetchTime = '2026-10-01T10:00:00.000Z') {
	return {
		lighthouseVersion: '12.8.2',
		fetchTime,
		categories: {
			performance: {
				score: 0.864,
				auditRefs: [
					{ id: 'largest-contentful-paint', group: 'metrics' },
					{ id: 'render-blocking-insight', group: 'insights' },
					{ id: 'image-delivery-insight', group: 'insights' },
					{ id: 'render-blocking-resources', group: 'diagnostics' },
					{ id: 'final-screenshot', group: 'hidden' },
					{ id: 'cache-insight', group: 'insights' },
					{ id: 'dom-size-insight', group: 'insights' }
				]
			},
			accessibility: {
				score: 0.94,
				auditRefs: [
					{ id: 'color-contrast', group: 'a11y-color-contrast' },
					{ id: 'label', group: 'a11y-names-labels' },
					{ id: 'video-caption', group: 'a11y-audio-video' }
				]
			},
			'best-practices': { score: 1, auditRefs: [] },
			seo: { score: null, auditRefs: [] }
		},
		audits: {
			'first-contentful-paint': { numericValue: 3312.4, displayValue: '3,3 s', score: 0.41 },
			'largest-contentful-paint': { numericValue: 3340, displayValue: '3,3 s', score: 0.68 },
			'cumulative-layout-shift': { numericValue: 0.01, displayValue: '0,01', score: 1 },
			'render-blocking-insight': {
				title: 'Requêtes qui bloquent l’affichage',
				description: 'Les requêtes bloquent le premier rendu. [En savoir plus](https://developer.chrome.com/x).',
				score: 0,
				scoreDisplayMode: 'metricSavings',
				displayValue: 'Économies estimées : 600 ms',
				metricSavings: { FCP: 600, LCP: 450 }
			},
			'image-delivery-insight': {
				title: 'Améliorer l’affichage des images',
				description: 'Utilisez le format [WebP](https://web.dev/webp) et `srcset`.',
				score: 0.5,
				scoreDisplayMode: 'metricSavings',
				metricSavings: { LCP: 150 },
				details: { overallSavingsBytes: 120_000 }
			},
			'render-blocking-resources': { title: 'Ancien diagnostic', score: 0, scoreDisplayMode: 'metricSavings' },
			'cache-insight': {
				title: 'Durée de cache efficace',
				score: 0.5,
				scoreDisplayMode: 'metricSavings',
				details: { overallSavingsMs: 0, overallSavingsBytes: 900_000 }
			},
			'dom-size-insight': { title: 'Taille du DOM', score: 1, scoreDisplayMode: 'informative' },
			'color-contrast': {
				title: 'Contraste insuffisant',
				description: 'Un texte peu contrasté est difficile à lire. [Découvrez comment fournir un contraste suffisant](https://dequeuniversity.com/x).',
				score: 0,
				scoreDisplayMode: 'binary'
			},
			label: { title: 'Libellés de formulaire', score: 1, scoreDisplayMode: 'binary' },
			'video-caption': { title: 'Sous-titres', score: null, scoreDisplayMode: 'notApplicable' }
		}
	};
}

function parsed(performance: number): ParsedSpeed {
	return {
		scores: { performance, accessibility: 90, 'best-practices': 100, seo: 100 },
		metrics: { lcp: { value: 2000, display: '2,0 s', score: 0.9 } },
		advice: [],
		lighthouseVersion: '12.8.2'
	};
}

/** Détail reconnaissable d'un passage : le poids total porte sa note. */
function detailOf(performance: number): SpeedDetail {
	return { requests: [], weights: [{ type: 'total', requests: 1, bytes: performance }], findings: [], lcp: null };
}

function run(performance: number, fetchTime: string): SpeedRun {
	return { ...parsed(performance), detail: detailOf(performance), fetchTime, report: `rapport ${performance}` };
}

function memoryReports(): SpeedReportStore & { files: Map<string, string> } {
	const files = new Map<string, string>();
	return {
		files,
		get: async (key) => {
			const value = files.get(key);
			return value === undefined ? null : { text: async () => value };
		},
		put: async (key, value) => void files.set(key, value),
		delete: async (keys) => void keys.forEach((key) => files.delete(key))
	};
}

async function queueSize(db: D1Like): Promise<number> {
	return (await db.prepare('SELECT COUNT(*) AS total FROM speed_queue').first<{ total: number }>())?.total ?? 0;
}

describe('pageSpeedKey', () => {
	it('lit la clé, rien si absente ou vide', () => {
		expect(pageSpeedKey({ PAGESPEED_API_KEY: ' abc ' })).toBe('abc');
		expect(pageSpeedKey({ PAGESPEED_API_KEY: '' })).toBeNull();
		expect(pageSpeedKey(undefined)).toBeNull();
	});
});

describe('parseLighthouse', () => {
	it('notes sur 100, mesures et conseils triés par gain', () => {
		const result = parseLighthouse(lighthouseFixture());
		expect(result.scores).toEqual({ performance: 86, accessibility: 94, 'best-practices': 100, seo: null });
		expect(result.metrics.lcp).toEqual({ value: 3340, display: '3,3 s', score: 0.68 });
		expect(result.metrics.tbt).toBeUndefined();
		expect(result.lighthouseVersion).toBe('12.8.2');
		expect(result.advice.map((advice) => advice.id)).toEqual([
			'render-blocking-insight',
			'image-delivery-insight',
			'cache-insight',
			'color-contrast'
		]);
	});

	it('gain le plus fort entre LCP, FCP et le total, liens Markdown retirés', () => {
		const [renderBlocking, images, cache, contrast] = parseLighthouse(lighthouseFixture()).advice;
		expect(contrast.description).toBe('Un texte peu contrasté est difficile à lire.');
		expect(renderBlocking).toMatchObject({
			category: 'performance',
			savingsMs: 600,
			display: 'Économies estimées : 600 ms',
			description: 'Les requêtes bloquent le premier rendu.'
		});
		expect(images.description).toBe('Utilisez le format WebP et srcset.');
		expect(images.savingsBytes).toBe(120_000);
		expect(cache).toMatchObject({ savingsMs: 0, savingsBytes: 900_000 });
	});
});

describe('runPageSpeed', () => {
	it('interroge Google en français avec les quatre catégories', async () => {
		const fetchMock = vi.fn(async (_url: string) => Response.json({ lighthouseResult: lighthouseFixture() }));
		const result = await runPageSpeed({
			url: 'https://galerie-exemple.fr/',
			strategy: 'mobile',
			key: 'cle',
			fetchFn: fetchMock as unknown as typeof fetch
		});
		const url = new URL(fetchMock.mock.calls[0][0]);
		expect(url.origin + url.pathname).toBe('https://pagespeedonline.googleapis.com/pagespeedonline/v5/runPagespeed');
		expect(url.searchParams.get('url')).toBe('https://galerie-exemple.fr/');
		expect(url.searchParams.get('strategy')).toBe('MOBILE');
		expect(url.searchParams.get('locale')).toBe('fr');
		expect(url.searchParams.get('key')).toBe('cle');
		expect(url.searchParams.getAll('category')).toEqual(['PERFORMANCE', 'ACCESSIBILITY', 'BEST_PRACTICES', 'SEO']);
		expect(result.scores.performance).toBe(86);
		expect(result.fetchTime).toBe('2026-10-01T10:00:00.000Z');
		expect(JSON.parse(result.report).lighthouseResult.lighthouseVersion).toBe('12.8.2');
	});

	it('refuse une réponse sans heure de mesure : une mesure resservie ne serait pas reconnue', async () => {
		const { fetchTime: _removed, ...withoutTime } = lighthouseFixture();
		const fetchFn = (async () => Response.json({ lighthouseResult: withoutTime })) as unknown as typeof fetch;
		await expect(runPageSpeed({ url: 'https://x.fr/', strategy: 'mobile', key: 'k', fetchFn })).rejects.toMatchObject({ code: 'failed' });
	});

	it.each([
		[Response.json({ error: { message: 'Quota exceeded' } }, { status: 429 }), 'quota'],
		[Response.json({ error: { message: 'API key not valid. Please pass a valid API key.' } }, { status: 400 }), 'key'],
		[Response.json({ error: { message: 'Lighthouse returned error: FAILED_DOCUMENT_REQUEST.' } }, { status: 500 }), 'unreachable'],
		[Response.json({ lighthouseResult: { runtimeError: { code: 'ERRORED_DOCUMENT_REQUEST' } } }), 'unreachable'],
		[new Response('oops', { status: 503 }), 'failed']
	])('traduit les erreurs de Google (%#)', async (response, code) => {
		const fetchFn = (async () => response) as unknown as typeof fetch;
		await expect(runPageSpeed({ url: 'https://x.fr/', strategy: 'desktop', key: 'k', fetchFn })).rejects.toMatchObject({ code });
	});

	it('délai dépassé', async () => {
		const fetchFn = (async () => {
			throw new DOMException('timeout', 'TimeoutError');
		}) as unknown as typeof fetch;
		await expect(runPageSpeed({ url: 'https://x.fr/', strategy: 'mobile', key: 'k', fetchFn })).rejects.toMatchObject({
			code: 'timeout'
		});
	});
});

describe('stockage', () => {
	it('dernière analyse par appareil, historique dans l’ordre, 30 analyses gardées', async () => {
		const db = memoryD1();
		for (let index = 0; index < 32; index++) {
			await saveSpeedAudit(db, {
				siteId: SITE,
				path: '/',
				strategy: 'mobile',
				parsed: parsed(50 + index),
				now: new Date(Date.UTC(2026, 9, 1, 0, index))
			});
		}
		await saveSpeedAudit(db, { siteId: SITE, path: '/', strategy: 'desktop', parsed: parsed(99), now: new Date('2026-10-02') });
		await saveSpeedAudit(db, { siteId: 'autre', path: '/', strategy: 'mobile', parsed: parsed(10), now: new Date('2026-10-03') });

		const latest = await latestSpeedAudits(db, SITE, '/');
		expect(latest.mobile?.scores.performance).toBe(81);
		expect(latest.mobile?.metrics.lcp?.display).toBe('2,0 s');
		expect(latest.desktop?.scores.performance).toBe(99);

		const history = await speedHistory(db, SITE, '/');
		const mobile = history.filter((point) => point.strategy === 'mobile');
		expect(mobile).toHaveLength(30);
		expect(mobile[0].performance).toBe(52);
		expect(history.at(-1)).toMatchObject({ strategy: 'desktop', performance: 99 });
	});
});

describe('analyzeSpeed', () => {
	it('enregistre l’appareil réussi et rend l’erreur de l’autre', async () => {
		const db = memoryD1();
		const fetchFn = (async (url: string) =>
			url.includes('strategy=MOBILE')
				? Response.json({ lighthouseResult: lighthouseFixture() })
				: Response.json({ error: { message: 'Quota exceeded' } }, { status: 429 })) as unknown as typeof fetch;
		const { audits, errors } = await analyzeSpeed({
			db,
			siteId: SITE,
			origin: 'https://galerie-exemple.fr',
			path: '/oeuvres/l%C3%A9a',
			key: 'k',
			fetchFn
		});
		expect(audits.map((audit) => audit.strategy)).toEqual(['mobile']);
		expect(errors.map((error) => error.code)).toEqual(['quota']);
		expect((await latestSpeedAudits(db, SITE, '/oeuvres/l%C3%A9a')).mobile?.scores.performance).toBe(86);
	});
});

describe('passages et médiane', () => {
	it('la note suit le passage médian, une mesure resservie n’est pas comptée', async () => {
		const db = memoryD1();
		const reports = memoryReports();
		const first = run(85, '2026-10-01T10:00:00.000Z');
		const audit = await saveSpeedAudit(db, {
			siteId: SITE,
			path: '/',
			strategy: 'mobile',
			parsed: first,
			fetchTime: first.fetchTime,
			report: first.report,
			runsTarget: 3,
			reports,
			now: new Date('2026-10-01T10:00:05Z')
		});
		expect(audit).toMatchObject({ runs: 1, runsTarget: 3, range: null });
		expect([...reports.files.keys()]).toEqual([`speed-reports/${SITE}/${audit.id}/1.json`]);

		expect(await addSpeedPass(db, { auditId: audit.id, run: run(40, first.fetchTime), reports })).toBe('duplicate');
		expect(await addSpeedPass(db, { auditId: audit.id, run: run(99, '2026-10-01T10:05:00.000Z'), reports })).toBe('added');
		// Deux passages : le moins bon est affiché.
		expect((await latestSpeedAudits(db, SITE, '/')).mobile).toMatchObject({ runs: 2, scores: { performance: 85 }, range: { low: 85, high: 99 } });
		expect(reports.files.size).toBe(2);

		expect(await addSpeedPass(db, { auditId: audit.id, run: run(92, '2026-10-01T10:10:00.000Z'), reports })).toBe('complete');
		expect((await latestSpeedAudits(db, SITE, '/')).mobile).toMatchObject({ runs: 3, scores: { performance: 92 }, range: { low: 85, high: 99 } });
		// Seul le rapport du passage médian reste.
		expect([...reports.files.entries()]).toEqual([[`speed-reports/${SITE}/${audit.id}/3.json`, 'rapport 92']]);

		expect(await addSpeedPass(db, { auditId: audit.id, run: run(10, '2026-10-01T10:15:00.000Z'), reports })).toBe('complete');
		expect(await addSpeedPass(db, { auditId: 'inconnue', run: run(10, 'x'), reports })).toBe('missing');
		expect((await latestSpeedAudits(db, SITE, '/')).mobile?.scores.performance).toBe(92);
	});

	it('le détail des ressources suit le passage médian, et lui seul est gardé une fois l’analyse close', async () => {
		const db = memoryD1();
		const reports = memoryReports();
		const first = run(85, '2026-10-01T10:00:00.000Z');
		const audit = await saveSpeedAudit(db, {
			siteId: SITE,
			path: '/',
			strategy: 'mobile',
			parsed: first,
			fetchTime: first.fetchTime,
			report: first.report,
			detail: first.detail,
			runsTarget: 3,
			reports,
			now: new Date('2026-10-01T10:00:05Z')
		});
		expect(audit).toMatchObject({ detail: detailOf(85), hasReport: true });

		await addSpeedPass(db, { auditId: audit.id, run: run(99, '2026-10-01T10:05:00.000Z'), reports });
		expect((await latestSpeedAudits(db, SITE, '/')).mobile?.detail).toEqual(detailOf(85));
		await addSpeedPass(db, { auditId: audit.id, run: run(92, '2026-10-01T10:10:00.000Z'), reports });
		expect((await latestSpeedAudits(db, SITE, '/')).mobile).toMatchObject({ detail: detailOf(92), hasReport: true });

		const stored = await db.prepare('SELECT passes FROM speed_audits WHERE id = ?').bind(audit.id).first<{ passes: string }>();
		const passes = JSON.parse(stored?.passes ?? '[]') as Array<{ detail?: SpeedDetail }>;
		expect(passes.map((pass) => pass.detail)).toEqual([undefined, undefined, detailOf(92)]);
	});

	it('vue d’ensemble : dernière mesure mobile de chaque page, avec le poids du passage médian', async () => {
		const db = memoryD1();
		const save = (path: string, strategy: 'mobile' | 'desktop', performance: number, at: string, detail?: SpeedDetail) =>
			saveSpeedAudit(db, { siteId: SITE, path, strategy, parsed: parsed(performance), detail, now: new Date(at) });
		await save('/', 'mobile', 60, '2026-10-01T10:00:00Z', detailOf(900));
		await save('/', 'mobile', 80, '2026-10-02T10:00:00Z', detailOf(700));
		await save('/', 'desktop', 99, '2026-10-03T10:00:00Z', detailOf(1));
		await save('/contact', 'mobile', 95, '2026-10-01T10:00:00Z');
		await saveSpeedAudit(db, { siteId: 'autre-site', path: '/ailleurs', strategy: 'mobile', parsed: parsed(10), now: new Date('2026-10-01T10:00:00Z') });
		const summaries = await latestSpeedSummaries(db, SITE);
		expect([...summaries.keys()].sort()).toEqual(['/', '/contact']);
		expect(summaries.get('/')?.mobile).toEqual({
			scores: { performance: 80, accessibility: 90, 'best-practices': 100, seo: 100 },
			metrics: { lcp: '2,0 s' },
			bytes: 700,
			measuredAt: '2026-10-02T10:00:00.000Z'
		});
		expect(summaries.get('/')?.desktop).toMatchObject({ scores: { performance: 99 }, bytes: 1 });
		expect(summaries.get('/contact')).toMatchObject({ mobile: { scores: { performance: 95 }, bytes: null } });
		expect(summaries.get('/contact')?.desktop).toBeUndefined();
		// La courbe de poids suit les mêmes analyses, dans l'ordre.
		expect((await speedHistory(db, SITE, '/')).map((point) => point.bytes)).toEqual([900, 700, 1]);
		expect((await speedHistory(db, SITE, '/contact'))[0].bytes).toBeNull();
	});

	it('met en file la mesure des pages données, mobile et ordinateur, sauf un appareil mesuré depuis peu', async () => {
		const db = memoryD1();
		await saveSpeedAudit(db, { siteId: SITE, path: '/recente', strategy: 'mobile', parsed: parsed(90), now: new Date('2026-11-30T09:00:00Z') });
		await saveSpeedAudit(db, { siteId: SITE, path: '/ancienne', strategy: 'mobile', parsed: parsed(90), now: new Date('2026-11-01T09:00:00Z') });
		const now = new Date('2026-11-30T12:00:00Z');
		const input = { siteId: SITE, origin: 'https://www.example.com', paths: ['/recente', '/ancienne'], locale: 'fr', now, freshSince: new Date('2026-11-29T12:00:00Z') };
		// « /recente » : seul l'ordinateur manque. « /ancienne » : les deux sont à refaire.
		expect(await queueSpeedAudits(db, input)).toBe(3);
		expect(await speedQueueSize(db, SITE)).toBe(3);
		expect(await speedQueueSize(db, 'autre-site')).toBe(0);
		const { results } = await db.prepare('SELECT path, strategy, audit_id, url FROM speed_queue ORDER BY path, strategy').bind().all<Record<string, string>>();
		expect(results).toEqual([
			{ path: '/ancienne', strategy: 'desktop', audit_id: '', url: 'https://www.example.com/ancienne' },
			{ path: '/ancienne', strategy: 'mobile', audit_id: '', url: 'https://www.example.com/ancienne' },
			{ path: '/recente', strategy: 'desktop', audit_id: '', url: 'https://www.example.com/recente' }
		]);
		// Un second clic ne double pas la file.
		expect(await queueSpeedAudits(db, input)).toBe(3);
		expect(await speedQueueSize(db, SITE)).toBe(3);
	});

	it('pages à mesurer en priorité : l’accueil, les plus vues, puis les autres par ordre alphabétique', () => {
		const paths = ['/contact', '/b', '/', '/a', '/galerie', '/a'];
		const rank = new Map([
			['/galerie', 0],
			['/contact', 1],
			['/retiree', 2]
		]);
		expect(mainSpeedPaths(paths, rank, 10)).toEqual(['/', '/galerie', '/contact', '/a', '/b']);
		expect(mainSpeedPaths(paths, rank, 2)).toEqual(['/', '/galerie']);
		expect(mainSpeedPaths(['/z', '/y'], new Map(), 5)).toEqual(['/y', '/z']);
	});

	it('instantanés du site : un par nom et par adresse, et ses mesures par appareil', async () => {
		const db = memoryD1();
		const save = (path: string, strategy: 'mobile' | 'desktop', performance: number, at: string) =>
			saveSpeedAudit(db, { siteId: SITE, path, strategy, parsed: parsed(performance), now: new Date(at) });
		await save('/', 'mobile', 50, '2026-10-01T10:00:00Z');
		await save('/', 'desktop', 70, '2026-10-01T10:00:00Z');
		expect(await pinSpeedAudits(db, SITE, '/', 'Avant la refonte')).toBe('pinned');
		await save('/', 'mobile', 95, '2026-11-01T10:00:00Z');
		await save('/', 'desktop', 99, '2026-11-01T10:00:00Z');
		expect(await pinSpeedAudits(db, SITE, '/', 'Après la refonte')).toBe('pinned');
		await save('https://ancien.example.com/', 'mobile', 40, '2026-10-15T10:00:00Z');
		expect(await pinSpeedAudits(db, SITE, 'https://ancien.example.com/', 'Ancien site')).toBe('pinned');

		expect(await speedSnapshots(db, SITE)).toEqual([
			{ path: '/', label: 'Après la refonte' },
			{ path: 'https://ancien.example.com/', label: 'Ancien site' },
			{ path: '/', label: 'Avant la refonte' }
		]);
		expect(await speedSnapshots(db, 'autre-site')).toEqual([]);

		const before = await snapshotSpeedAudits(db, SITE, '/', 'Avant la refonte');
		expect(before.mobile?.scores.performance).toBe(50);
		expect(before.desktop?.scores.performance).toBe(70);
		const old = await snapshotSpeedAudits(db, SITE, 'https://ancien.example.com/', 'Ancien site');
		expect(old.mobile?.scores.performance).toBe(40);
		expect(old.desktop).toBeUndefined();
		expect(await snapshotSpeedAudits(db, SITE, '/', 'Inconnu')).toEqual({});
		expect(await measuredSpeedPaths(db, SITE)).toEqual(new Set(['/', 'https://ancien.example.com/']));
		expect(await measuredSpeedPaths(db, 'autre-site')).toEqual(new Set());

		// Le même nom réutilisé plus tard, en mobile seulement : l'ancien ordinateur n'y est pas mêlé.
		await save('/', 'mobile', 77, '2026-12-01T10:00:00Z');
		await db.prepare("UPDATE speed_audits SET pinned_label = 'Avant la refonte' WHERE site_id = ? AND path = '/' AND performance = 77").bind(SITE).run();
		const reused = await snapshotSpeedAudits(db, SITE, '/', 'Avant la refonte');
		expect(reused.mobile?.scores.performance).toBe(77);
		expect(reused.desktop).toBeUndefined();
		expect(await snapshotSpeedAudits(db, 'autre-site', '/', 'Avant la refonte')).toEqual({});
	});

	it('une analyse sans détail ni rapport l’annonce', async () => {
		const db = memoryD1();
		await saveSpeedAudit(db, { siteId: SITE, path: '/', strategy: 'mobile', parsed: parsed(70), now: new Date('2026-10-01T10:00:00Z') });
		expect((await latestSpeedAudits(db, SITE, '/')).mobile).toMatchObject({ detail: null, hasReport: false });
	});

	it('relit le film et le détail dans le rapport gardé, pour le site de l’analyse seulement', async () => {
		const db = memoryD1();
		const reports = memoryReports();
		const frame = 'data:image/jpeg;base64,AAAA';
		const report = JSON.stringify({
			lighthouseResult: {
				audits: {
					'screenshot-thumbnails': { details: { items: [{ timing: 300, data: frame }] } },
					'resource-summary': { details: { items: [{ resourceType: 'total', requestCount: 4, transferSize: 2048 }] } }
				}
			}
		});
		const kept = await saveSpeedAudit(db, { siteId: SITE, path: '/', strategy: 'mobile', parsed: parsed(70), report, reports, now: new Date('2026-10-01T10:00:00Z') });
		expect(await readSpeedReport(db, reports, SITE, kept.id)).toEqual({
			detail: { requests: [], weights: [{ type: 'total', requests: 4, bytes: 2048 }], findings: [], lcp: null, milestones: [], chains: [] },
			film: { frames: [{ ms: 300, data: frame }], final: null }
		});
		expect(await readSpeedReport(db, reports, 'autre-site', kept.id)).toBeNull();
		expect(await readSpeedReport(db, null, SITE, kept.id)).toBeNull();

		const bare = await saveSpeedAudit(db, { siteId: SITE, path: '/a', strategy: 'mobile', parsed: parsed(70), now: new Date('2026-10-01T10:00:00Z') });
		expect(await readSpeedReport(db, reports, SITE, bare.id)).toBeNull();
		// Rapport illisible ou disparu du stockage : rien à montrer, pas d'erreur.
		const broken = await saveSpeedAudit(db, { siteId: SITE, path: '/b', strategy: 'mobile', parsed: parsed(70), report: '<html>', reports, now: new Date('2026-10-01T10:00:00Z') });
		expect(await readSpeedReport(db, reports, SITE, broken.id)).toBeNull();
		reports.files.clear();
		expect(await readSpeedReport(db, reports, SITE, kept.id)).toBeNull();
	});

	it('reconnaît les fichiers de la médiathèque, original ou taille réduite, sans motif LIKE trop long pour D1', async () => {
		const db = memoryD1();
		const site = '8c54713d-0000-4000-8000-32871ecce32a';
		const first = 'c44e677e-0000-4000-8000-15bf7cdf0d2e';
		const second = '174d5e98-0000-4000-8000-a7a7f7794c8f';
		const add = (id: string, owner: string, name: string) =>
			db
				.prepare('INSERT INTO media (id, site_id, filename, original_name, url, type, size) VALUES (?, ?, ?, ?, ?, ?, ?)')
				.bind(`${owner}-${id}`, owner, `${site}/${id}.webp`, name, `/r2/${site}/${id}.webp`, 'image/webp', 10)
				.run();
		await add(first, site, 'paysage.jpg');
		await add(second, site, 'portrait.jpg');
		// Même chemin enregistré pour un autre site : il ne doit pas être rendu.
		await add('00000000-0000-4000-8000-000000000000', 'autre-site', 'ailleurs.jpg');
		// Un voisin dont le nom commence pareil ne doit pas être confondu.
		await add(`${first}0`, site, 'voisin.jpg');

		const detail: SpeedDetail = {
			requests: [
				{ url: `https://www.example.com/r2/${site}/${first}.w800.ab12.avif`, type: 'image', start: 0, end: 1, bytes: 1, status: 200, thirdParty: false },
				{ url: 'https://www.example.com/_app/immutable/a.css', type: 'stylesheet', start: 0, end: 1, bytes: 1, status: 200, thirdParty: false }
			],
			weights: [],
			findings: [
				{
					id: 'image-delivery-insight',
					title: 'Images',
					resources: [
						{ url: `/r2/${site}/${second}.webp`, label: null, bytes: 1, savedBytes: 1, savedMs: 0 },
						{ url: `/r2/${site}/00000000-0000-4000-8000-000000000000.webp`, label: null, bytes: 1, savedBytes: 1, savedMs: 0 },
						{ url: null, label: 'Service tiers', bytes: 1, savedBytes: 0, savedMs: 0 }
					]
				}
			],
			lcp: null
		};
		expect(await speedMediaIndex(db, site, [detail, null])).toEqual({
			[`/r2/${site}/${first}`]: { name: 'paysage.jpg' },
			[`/r2/${site}/${second}`]: { name: 'portrait.jpg' }
		});
		expect(await speedMediaIndex(db, site, [null])).toEqual({});
	});

	it('la purge efface les rapports des analyses retirées et épargne les instantanés épinglés', async () => {
		const db = memoryD1();
		const reports = memoryReports();
		const save = (index: number) =>
			saveSpeedAudit(db, {
				siteId: SITE,
				path: '/',
				strategy: 'mobile',
				parsed: parsed(index),
				report: `rapport ${index}`,
				reports,
				now: new Date(Date.UTC(2026, 9, 1, 0, index))
			});
		await save(0);
		expect(await pinSpeedAudits(db, SITE, '/', 'Avant la refonte')).toBe('pinned');
		for (let index = 1; index <= 32; index++) await save(index);

		const history = await speedHistory(db, SITE, '/');
		expect(history).toHaveLength(31);
		expect(history.slice(0, 2).map((point) => point.performance)).toEqual([0, 3]);
		expect(reports.files.size).toBe(31);
		expect([...reports.files.values()]).toContain('rapport 0');
		expect([...reports.files.values()]).not.toContain('rapport 1');

		const [pinned] = await pinnedSpeedAudits(db, SITE, '/');
		expect(pinned).toMatchObject({ pinnedLabel: 'Avant la refonte', scores: { performance: 0 } });
		await unpinSpeedAudit(db, 'autre', pinned.id);
		expect(await pinnedSpeedAudits(db, SITE, '/')).toHaveLength(1);
		await unpinSpeedAudit(db, SITE, pinned.id);
		expect(await pinnedSpeedAudits(db, SITE, '/')).toHaveLength(0);
	});

	it('épinglage : rien à épingler sans analyse, plafond par site', async () => {
		const db = memoryD1();
		expect(await pinSpeedAudits(db, SITE, '/', 'Vide')).toBe('none');
		for (let index = 0; index < MAX_PINNED; index++) {
			for (const strategy of ['mobile', 'desktop'] as const) {
				await saveSpeedAudit(db, { siteId: SITE, path: `/p${index}`, strategy, parsed: parsed(80), now: new Date(Date.UTC(2026, 9, 1, 0, index)) });
			}
			expect(await pinSpeedAudits(db, SITE, `/p${index}`, `Instantané ${index}`)).toBe('pinned');
		}
		await saveSpeedAudit(db, { siteId: SITE, path: '/de-trop', strategy: 'mobile', parsed: parsed(80), now: new Date('2026-10-02') });
		expect(await pinSpeedAudits(db, SITE, '/de-trop', 'De trop')).toBe('limit');
		// Renommer un instantané déjà épinglé reste possible au plafond.
		expect(await pinSpeedAudits(db, SITE, '/p0', 'Renommé')).toBe('pinned');
	});

	it('adresses externes listées à part, chemins épinglés retrouvés même sans page', async () => {
		const db = memoryD1();
		const external = 'https://ancien-site-exemple.fr/';
		for (const strategy of ['mobile', 'desktop'] as const) {
			await saveSpeedAudit(db, { siteId: SITE, path: external, strategy, parsed: parsed(60), now: new Date('2026-10-01T10:00:00Z') });
		}
		await saveSpeedAudit(db, { siteId: SITE, path: '/retiree', strategy: 'mobile', parsed: parsed(90), now: new Date('2026-10-01T10:00:00Z') });
		expect(await externalSpeedPaths(db, SITE)).toEqual([external]);
		expect(await pinnedSpeedPaths(db, SITE)).toEqual([]);
		await pinSpeedAudits(db, SITE, '/retiree', 'Avant retrait');
		expect(await pinnedSpeedPaths(db, SITE)).toEqual(['/retiree']);
	});

	it('limite de débit des adresses externes : réservée avant la mesure, par site et par heure', async () => {
		const db = memoryD1();
		const at = (minute: number) => new Date(Date.UTC(2026, 9, 1, 10, minute));
		// Rien n'est enregistré dans speed_audits : une mesure qui échoue compte quand même.
		expect(await reserveExternalSpeed(db, SITE, 2, at(0))).toBe(true);
		expect(await reserveExternalSpeed(db, SITE, 2, at(1))).toBe(true);
		expect(await reserveExternalSpeed(db, SITE, 2, at(2))).toBe(false);
		expect(await reserveExternalSpeed(db, SITE, 2, at(3))).toBe(false);
		expect(await reserveExternalSpeed(db, 'autre', 2, at(3))).toBe(true);
		// Un refus ne prolonge pas le blocage : la première réservation sort de l'heure glissante.
		expect(await reserveExternalSpeed(db, SITE, 2, at(61))).toBe(true);
	});
});

describe('file d’attente', () => {
	const google = (times: string[]) => {
		let call = 0;
		return (async () => Response.json({ lighthouseResult: lighthouseFixture(times[Math.min(call++, times.length - 1)]) })) as unknown as typeof fetch;
	};

	it('une analyse à la main inscrit ses passages suivants, faits tour après tour', async () => {
		const db = memoryD1();
		const reports = memoryReports();
		const base = { db, key: 'k', reports };
		const { audits } = await analyzeSpeed({
			...base,
			siteId: SITE,
			origin: 'https://galerie-exemple.fr',
			path: '/',
			runsTarget: 3,
			fetchFn: google(['2026-10-01T10:00:00.000Z'])
		});
		expect(audits).toHaveLength(2);
		expect(await queueSize(db)).toBe(2);

		// Google ressert la mesure du clic : rien n'est compté, le passage reste en attente.
		expect(await processSpeedQueue({ ...base, fetchFn: google(['2026-10-01T10:00:00.000Z']) })).toEqual({ done: 0, waiting: 2, dropped: 0 });
		expect((await latestSpeedAudits(db, SITE, '/')).mobile?.runs).toBe(1);

		expect(await processSpeedQueue({ ...base, fetchFn: google(['2026-10-01T10:05:00.000Z']) })).toEqual({ done: 0, waiting: 2, dropped: 0 });
		expect(await processSpeedQueue({ ...base, fetchFn: google(['2026-10-01T10:10:00.000Z']) })).toEqual({ done: 2, waiting: 0, dropped: 0 });
		expect(await queueSize(db)).toBe(0);
		const latest = await latestSpeedAudits(db, SITE, '/');
		expect(latest.mobile).toMatchObject({ runs: 3, runsTarget: 3 });
		expect(latest.desktop).toMatchObject({ runs: 3, runsTarget: 3 });
		expect(reports.files.size).toBe(2);
	});

	it('abandonne un passage après cinq tours sans progrès', async () => {
		const db = memoryD1();
		await analyzeSpeed({ db, key: 'k', siteId: SITE, origin: 'https://galerie-exemple.fr', path: '/', runsTarget: 3, fetchFn: google(['2026-10-01T10:00:00.000Z']) });
		const quota = (async () => Response.json({ error: { message: 'Quota exceeded' } }, { status: 429 })) as unknown as typeof fetch;
		const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
		for (let turn = 0; turn < 4; turn++) {
			expect(await processSpeedQueue({ db, key: 'k', fetchFn: quota })).toEqual({ done: 0, waiting: 2, dropped: 0 });
		}
		expect(await processSpeedQueue({ db, key: 'k', fetchFn: quota })).toEqual({ done: 0, waiting: 0, dropped: 2 });
		expect(errors).toHaveBeenCalledTimes(10);
		errors.mockRestore();
		expect(await queueSize(db)).toBe(0);
		expect((await latestSpeedAudits(db, SITE, '/')).mobile?.runs).toBe(1);
	});

	it('analyse inscrite après une publication : un passage, enregistré avec son rapport', async () => {
		const db = memoryD1();
		const reports = memoryReports();
		await db
			.prepare(
				`INSERT INTO speed_queue (id, site_id, path, strategy, audit_id, url, locale, attempts, created_at)
				 VALUES ('q1', ?, '/contact', 'mobile', '', 'https://galerie-exemple.fr/contact', 'de', 0, '2026-10-01T10:00:00.000Z')`
			)
			.bind(SITE)
			.run();
		const fetchMock = vi.fn(async (_url: string) => Response.json({ lighthouseResult: lighthouseFixture() }));
		const report = await processSpeedQueue({ db, key: 'k', reports, fetchFn: fetchMock as unknown as typeof fetch, now: () => new Date('2026-10-01T10:05:00Z') });
		expect(report).toEqual({ done: 1, waiting: 0, dropped: 0 });
		const called = new URL(fetchMock.mock.calls[0][0]);
		expect(called.searchParams.get('url')).toBe('https://galerie-exemple.fr/contact');
		expect(called.searchParams.get('locale')).toBe('de');
		expect((await latestSpeedAudits(db, SITE, '/contact')).mobile).toMatchObject({ runs: 1, runsTarget: 1, scores: { performance: 86 } });
		expect(reports.files.size).toBe(1);
		expect(await queueSize(db)).toBe(0);
	});

	it('une analyse d’un seul passage n’inscrit rien', async () => {
		const db = memoryD1();
		await analyzeSpeed({ db, key: 'k', siteId: SITE, origin: 'https://galerie-exemple.fr', path: '/', fetchFn: google(['2026-10-01T10:00:00.000Z']) });
		expect(await queueSize(db)).toBe(0);
	});

	it('abandon : l’analyse est close sur les passages faits et n’annonce plus de passages à venir', async () => {
		const db = memoryD1();
		const reports = memoryReports();
		await analyzeSpeed({ db, key: 'k', reports, siteId: SITE, origin: 'https://galerie-exemple.fr', path: '/', runsTarget: 3, fetchFn: google(['2026-10-01T10:00:00.000Z']) });
		await processSpeedQueue({ db, key: 'k', reports, fetchFn: google(['2026-10-01T10:05:00.000Z']) });
		expect(reports.files.size).toBe(4);
		const quota = (async () => Response.json({ error: { message: 'Quota exceeded' } }, { status: 429 })) as unknown as typeof fetch;
		const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
		for (let turn = 0; turn < 5; turn++) await processSpeedQueue({ db, key: 'k', reports, fetchFn: quota });
		errors.mockRestore();
		expect(await queueSize(db)).toBe(0);
		expect((await latestSpeedAudits(db, SITE, '/')).mobile).toMatchObject({ runs: 2, runsTarget: 2 });
		expect(reports.files.size).toBe(2);
	});

	it('une panne du stockage ne fige pas la file et n’empêche pas les autres passages', async () => {
		const db = memoryD1();
		await analyzeSpeed({ db, key: 'k', siteId: SITE, origin: 'https://galerie-exemple.fr', path: '/', runsTarget: 2, fetchFn: google(['2026-10-01T10:00:00.000Z']) });
		const broken: SpeedReportStore = {
			get: async () => null,
			put: async (key) => {
				if (key.includes('/2.json')) throw new Error('R2 indisponible');
			},
			delete: async () => undefined
		};
		const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
		for (let turn = 0; turn < 4; turn++) {
			expect(await processSpeedQueue({ db, key: 'k', reports: broken, fetchFn: google(['2026-10-01T10:05:00.000Z']) })).toEqual({ done: 0, waiting: 2, dropped: 0 });
		}
		expect(await processSpeedQueue({ db, key: 'k', reports: broken, fetchFn: google(['2026-10-01T10:05:00.000Z']) })).toEqual({ done: 0, waiting: 0, dropped: 2 });
		errors.mockRestore();
		expect((await latestSpeedAudits(db, SITE, '/')).mobile).toMatchObject({ runs: 1, runsTarget: 1 });
	});

	it('les passages d’une analyse à la main passent avant les analyses après publication', async () => {
		const db = memoryD1();
		const insert = (id: string, path: string, strategy: string, createdAt: string) =>
			db
				.prepare(`INSERT INTO speed_queue (id, site_id, path, strategy, audit_id, url, locale, attempts, created_at) VALUES (?, ?, ?, ?, '', ?, 'fr', 0, ?)`)
				.bind(id, SITE, path, strategy, `https://galerie-exemple.fr${path}`, createdAt)
				.run();
		await insert('a', '/a', 'mobile', '2026-10-01T09:00:00.000Z');
		await insert('b', '/a', 'desktop', '2026-10-01T09:00:00.000Z');
		await analyzeSpeed({ db, key: 'k', siteId: SITE, origin: 'https://galerie-exemple.fr', path: '/', runsTarget: 2, now: () => new Date('2026-10-01T10:00:00Z'), fetchFn: google(['2026-10-01T10:00:00.000Z']) });
		expect(await processSpeedQueue({ db, key: 'k', fetchFn: google(['2026-10-01T10:05:00.000Z']) })).toEqual({ done: 2, waiting: 0, dropped: 0 });
		expect((await latestSpeedAudits(db, SITE, '/')).mobile?.runs).toBe(2);
		expect(await queueSize(db)).toBe(2);
		expect(await latestSpeedAudits(db, SITE, '/a')).toEqual({});
	});

	it('une page republiée pendant sa mesure reste à mesurer', async () => {
		const db = memoryD1();
		await db
			.prepare(`INSERT INTO speed_queue (id, site_id, path, strategy, audit_id, url, locale, attempts, created_at) VALUES ('q', ?, '/', 'mobile', '', 'https://galerie-exemple.fr/', 'fr', 0, '2026-10-01T10:00:00.000Z')`)
			.bind(SITE)
			.run();
		const republishDuringCall = (async () => {
			await db.prepare(`UPDATE speed_queue SET created_at = '2026-10-01T10:00:30.000Z' WHERE id = 'q'`).run();
			return Response.json({ lighthouseResult: lighthouseFixture() });
		}) as unknown as typeof fetch;
		await processSpeedQueue({ db, key: 'k', fetchFn: republishDuringCall });
		expect((await latestSpeedAudits(db, SITE, '/')).mobile?.runs).toBe(1);
		expect(await queueSize(db)).toBe(1);
	});
});
