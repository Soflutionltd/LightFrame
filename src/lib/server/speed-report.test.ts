import { describe, expect, it } from 'vitest';
import { mediaStemOf } from '#lib/types/speed.js';
import { extractSpeedDetail, extractSpeedFilm, speedReportOf, type SpeedReport } from './speed-report';

const ORIGIN = 'https://www.example.com';
const FRAME = 'data:image/jpeg;base64,/9j/4AAQSkZJRg==';

/** Extrait réduit d'un `lighthouseResult`, à la forme relevée sur Lighthouse 13.6.0. */
function reportFixture(): SpeedReport {
	return {
		entities: [
			{ name: 'example.com', isFirstParty: true },
			{ name: 'Fonts CDN', isFirstParty: false }
		],
		categories: {
			performance: {
				auditRefs: [
					{ id: 'largest-contentful-paint', group: 'metrics' },
					{ id: 'render-blocking-insight', group: 'insights' },
					{ id: 'image-delivery-insight', group: 'insights' },
					{ id: 'render-blocking-resources', group: 'diagnostics' },
					{ id: 'font-display-insight', group: 'insights' },
					{ id: 'third-parties-insight', group: 'insights' },
					{ id: 'network-requests', group: 'hidden' },
					{ id: 'total-byte-weight', group: 'diagnostics' }
				]
			}
		},
		audits: {
			'network-requests': {
				score: 1,
				scoreDisplayMode: 'informative',
				details: {
					type: 'table',
					items: [
						{
							url: `${ORIGIN}/r2/site-1/photo.w800.ab12.avif`,
							resourceType: 'Image',
							networkRequestTime: 1300.4,
							networkEndTime: 1650.6,
							transferSize: 289_116,
							statusCode: 200,
							entity: 'example.com'
						},
						{
							url: `${ORIGIN}/`,
							resourceType: 'Document',
							networkRequestTime: 1.8,
							networkEndTime: 1225.9,
							transferSize: 14_039,
							statusCode: 200,
							entity: 'example.com'
						},
						{
							url: 'https://fonts.example.net/serif.woff2',
							resourceType: 'Font',
							networkRequestTime: 1244.6,
							networkEndTime: 1275.8,
							transferSize: 39_076,
							statusCode: 200,
							entity: 'Fonts CDN'
						},
						{ url: `${ORIGIN}/api/visit`, resourceType: 'Fetch', networkRequestTime: 1900, networkEndTime: 1880, transferSize: 120, statusCode: 204, entity: 'example.com' },
						{ url: `data:image/svg+xml;base64,${'A'.repeat(900)}`, resourceType: 'Image', networkRequestTime: 1500, networkEndTime: 1500, transferSize: 0, statusCode: 200 },
						{ resourceType: 'Script' }
					]
				}
			},
			'resource-summary': {
				score: 1,
				scoreDisplayMode: 'informative',
				details: {
					type: 'table',
					items: [
						{ resourceType: 'total', label: 'Total', requestCount: 5, transferSize: 342_351 },
						{ resourceType: 'image', label: 'Image', requestCount: 2, transferSize: 289_116 },
						{ resourceType: 'third-party', label: 'Tiers', requestCount: 1, transferSize: 39_076 },
						{ resourceType: 'inconnu', label: '?', requestCount: 9, transferSize: 9 }
					]
				}
			},
			'render-blocking-insight': {
				title: 'Requêtes de blocage du rendu',
				score: 0,
				scoreDisplayMode: 'metricSavings',
				metricSavings: { LCP: 550, FCP: 550, Inconnue: 1 },
				details: {
					type: 'table',
					items: [
						{ url: `${ORIGIN}/_app/immutable/assets/a.css`, totalBytes: 1828, wastedMs: 452 },
						{ url: `${ORIGIN}/_app/immutable/assets/b.css`, totalBytes: 9420, wastedMs: 602 }
					]
				}
			},
			'image-delivery-insight': {
				title: 'Améliorer l’affichage des images',
				score: 0.5,
				scoreDisplayMode: 'metricSavings',
				details: {
					type: 'table',
					items: [
						{
							url: `${ORIGIN}/r2/site-1/photo.w800.ab12.avif`,
							totalBytes: 289_116,
							wastedBytes: 195_959,
							node: { type: 'node', nodeLabel: '  Paysage\nd’automne ', snippet: '<img src="…">' }
						}
					]
				}
			},
			'render-blocking-resources': {
				title: 'Ancien diagnostic',
				score: 0,
				scoreDisplayMode: 'metricSavings',
				details: { type: 'opportunity', items: [{ url: `${ORIGIN}/ancien.css`, wastedMs: 900 }] }
			},
			'font-display-insight': { title: 'Affichage de la police', score: 1, scoreDisplayMode: 'metricSavings', details: { type: 'table', items: [] } },
			'third-parties-insight': {
				title: 'Tiers',
				score: 0.5,
				scoreDisplayMode: 'numeric',
				details: { type: 'table', items: [{ entity: 'Fonts CDN', transferSize: 39_076, mainThreadTime: 12 }] }
			},
			'total-byte-weight': {
				title: 'Poids total',
				score: 0.4,
				scoreDisplayMode: 'informative',
				details: { type: 'table', items: [{ url: `${ORIGIN}/`, totalBytes: 14_039 }] }
			},
			'lcp-breakdown-insight': {
				score: 1,
				scoreDisplayMode: 'informative',
				details: {
					type: 'list',
					items: [
						{
							type: 'table',
							items: [
								{ subpart: 'timeToFirstByte', label: 'Time to First Byte', duration: 2.187 },
								{ subpart: 'elementRenderDelay', label: 'Délai d’affichage de l’élément', duration: 1421.024 },
								{ label: 'sans identifiant', duration: 5 }
							]
						},
						{ type: 'node', nodeLabel: 'Titre de la page', snippet: '<h1 class="titre">' }
					]
				}
			},
			metrics: {
				details: { type: 'debugdata', items: [{ timeToFirstByte: 602.4, firstContentfulPaint: 902, largestContentfulPaint: 902, interactive: 950, observedLoad: 1422, speedIndex: 2358 }] }
			},
			'document-latency-insight': {
				score: 1,
				scoreDisplayMode: 'metricSavings',
				details: { type: 'checklist', debugData: { type: 'debugdata', serverResponseTime: 2.4, redirectDuration: 597 } }
			},
			'network-dependency-tree-insight': {
				score: 0,
				scoreDisplayMode: 'numeric',
				details: {
					type: 'list',
					items: [
						{
							type: 'list-section',
							value: {
								type: 'network-tree',
								longestChain: { duration: 1453 },
								chains: {
									A: {
										url: `${ORIGIN}/`,
										navStartToEndTime: 1249,
										transferSize: 14_039,
										children: {
											'1.2': { url: `${ORIGIN}/b.js`, navStartToEndTime: 1453, transferSize: 4108, children: {} },
											'1.1': { url: `${ORIGIN}/a.css`, navStartToEndTime: 1312, transferSize: 8315, children: { '2.1': { url: `${ORIGIN}/police.woff2`, navStartToEndTime: 1400, transferSize: 38_000 } } }
										}
									}
								}
							}
						},
						{ type: 'list-section', value: { type: 'text', value: 'Aucune origine préconnectée' } }
					]
				}
			},
			'screenshot-thumbnails': {
				details: {
					type: 'filmstrip',
					items: [
						{ timing: 375.2, data: FRAME },
						{ timing: 750, data: 'https://www.example.com/pas-une-image.jpg' },
						{ timing: 1125, data: FRAME }
					]
				}
			},
			'final-screenshot': { details: { type: 'screenshot', data: FRAME } }
		}
	};
}

describe('extractSpeedDetail', () => {
	it('range les requêtes dans l’ordre du chargement et reconnaît les tiers', () => {
		const { requests } = extractSpeedDetail(reportFixture());
		expect(requests.map((request) => [request.type, request.start, request.end, request.thirdParty])).toEqual([
			['document', 2, 1226, false],
			['font', 1245, 1276, true],
			['image', 1300, 1651, false],
			['image', 1500, 1500, false],
			// Une fin antérieure au début (horloges du rapport) est ramenée au début.
			['other', 1900, 1900, false]
		]);
		expect(requests[2]).toMatchObject({ url: `${ORIGIN}/r2/site-1/photo.w800.ab12.avif`, bytes: 289_116, status: 200 });
	});

	it('ne garde d’une image intégrée que son type, jamais son contenu', () => {
		const { requests } = extractSpeedDetail(reportFixture());
		expect(requests[3].url).toBe('data:image/svg+xml');
	});

	it('ne dit aucune requête tierce quand le rapport ne nomme pas les entités', () => {
		const report = reportFixture();
		delete report.entities;
		expect(extractSpeedDetail(report).requests.some((request) => request.thirdParty)).toBe(false);
	});

	it('reprend le poids par type et ignore un type inconnu', () => {
		expect(extractSpeedDetail(reportFixture()).weights).toEqual([
			{ type: 'total', requests: 5, bytes: 342_351 },
			{ type: 'image', requests: 2, bytes: 289_116 },
			{ type: 'third-party', requests: 1, bytes: 39_076 }
		]);
	});

	it('rattache chaque défaut noté à ses ressources, le plus coûteux en tête', () => {
		const { findings } = extractSpeedDetail(reportFixture());
		expect(findings.map((finding) => finding.id)).toEqual(['render-blocking-insight', 'image-delivery-insight', 'third-parties-insight']);
		expect(findings[0].resources).toEqual([
			{ url: `${ORIGIN}/_app/immutable/assets/b.css`, label: null, bytes: 9420, savedBytes: 0, savedMs: 602 },
			{ url: `${ORIGIN}/_app/immutable/assets/a.css`, label: null, bytes: 1828, savedBytes: 0, savedMs: 452 }
		]);
		expect(findings[1].resources[0]).toEqual({
			url: `${ORIGIN}/r2/site-1/photo.w800.ab12.avif`,
			label: 'Paysage d’automne',
			bytes: 289_116,
			savedBytes: 195_959,
			savedMs: 0
		});
		// Un service tiers n'a pas d'adresse : son nom suffit.
		expect(findings[2].resources).toEqual([{ url: null, label: 'Fonts CDN', bytes: 39_076, savedBytes: 0, savedMs: 0 }]);
	});

	it('écarte l’ancien diagnostic en double, l’audit réussi et l’audit d’information', () => {
		const ids = extractSpeedDetail(reportFixture()).findings.map((finding) => finding.id);
		expect(ids).not.toContain('render-blocking-resources');
		expect(ids).not.toContain('font-display-insight');
		expect(ids).not.toContain('total-byte-weight');
	});

	it('nomme l’élément LCP et les étapes qui l’ont retardé', () => {
		expect(extractSpeedDetail(reportFixture()).lcp).toEqual({
			element: 'Titre de la page',
			phases: [
				{ id: 'timeToFirstByte', label: 'Time to First Byte', ms: 2 },
				{ id: 'elementRenderDelay', label: 'Délai d’affichage de l’élément', ms: 1421 }
			]
		});
	});

	it('dit quelles mesures chaque défaut améliorerait, sans inventer de mesure', () => {
		const { findings } = extractSpeedDetail(reportFixture());
		expect(findings.map((finding) => finding.metrics)).toEqual([['FCP', 'LCP'], [], []]);
	});

	it('relève les jalons du chargement, et omet ceux que le rapport ne donne pas', () => {
		expect(extractSpeedDetail(reportFixture()).milestones).toEqual([
			{ id: 'ttfb', ms: 602 },
			{ id: 'fcp', ms: 902 },
			{ id: 'lcp', ms: 902 },
			{ id: 'tti', ms: 950 },
			{ id: 'load', ms: 1422 }
		]);
		const partial = reportFixture();
		partial.audits = { metrics: { details: { items: [{ firstContentfulPaint: 800 }] } } };
		expect(extractSpeedDetail(partial).milestones).toEqual([{ id: 'fcp', ms: 800 }]);
	});

	it('relève le temps de redirection et de réponse du serveur', () => {
		expect(extractSpeedDetail(reportFixture()).timings).toEqual({ redirectMs: 597, serverMs: 2 });
		const partial = reportFixture();
		partial.audits = { 'document-latency-insight': { details: { debugData: { serverResponseTime: 2 } } } };
		expect(extractSpeedDetail(partial).timings).toBeUndefined();
	});

	it('met à plat les chaînes de requêtes critiques, chaque requête après celle dont elle dépend', () => {
		expect(extractSpeedDetail(reportFixture()).chains).toEqual([
			{ url: `${ORIGIN}/`, depth: 0, end: 1249, bytes: 14_039 },
			{ url: `${ORIGIN}/a.css`, depth: 1, end: 1312, bytes: 8315 },
			{ url: `${ORIGIN}/police.woff2`, depth: 2, end: 1400, bytes: 38_000 },
			{ url: `${ORIGIN}/b.js`, depth: 1, end: 1453, bytes: 4108 }
		]);
	});

	it('rend un détail vide pour un rapport sans audits', () => {
		expect(extractSpeedDetail({})).toEqual({ requests: [], weights: [], findings: [], lcp: null, milestones: [], timings: undefined, chains: [] });
	});

	it('borne le nombre de requêtes gardées', () => {
		const report = reportFixture();
		const many = Array.from({ length: 400 }, (_, index) => ({ url: `${ORIGIN}/f${index}.js`, resourceType: 'Script', networkRequestTime: index, networkEndTime: index + 1 }));
		report.audits = { 'network-requests': { details: { items: many } } };
		expect(extractSpeedDetail(report).requests).toHaveLength(150);
	});
});

describe('extractSpeedFilm', () => {
	it('garde les vignettes qui sont des images intégrées, et la capture finale', () => {
		expect(extractSpeedFilm(reportFixture())).toEqual({
			frames: [
				{ ms: 375, data: FRAME },
				{ ms: 1125, data: FRAME }
			],
			final: FRAME
		});
	});

	it('rend un film vide sans capture', () => {
		expect(extractSpeedFilm({})).toEqual({ frames: [], final: null });
	});
});

describe('speedReportOf', () => {
	it('lit le rapport d’une réponse brute de PageSpeed Insights', () => {
		expect(speedReportOf(JSON.stringify({ lighthouseResult: { audits: {} } }))).toEqual({ audits: {} });
	});

	it('rend `null` pour une réponse illisible ou sans rapport', () => {
		expect(speedReportOf('<html>')).toBeNull();
		expect(speedReportOf('{}')).toBeNull();
		expect(speedReportOf('null')).toBeNull();
	});
});

describe('mediaStemOf', () => {
	it('donne le même chemin à un original et à ses tailles réduites', () => {
		expect(mediaStemOf('/r2/site-1/photo.webp')).toBe('/r2/site-1/photo');
		expect(mediaStemOf(`${ORIGIN}/r2/site-1/photo.w800.ab12.avif`)).toBe('/r2/site-1/photo');
	});

	it('rend `null` hors de la médiathèque', () => {
		expect(mediaStemOf(`${ORIGIN}/_app/immutable/assets/a.css`)).toBeNull();
		expect(mediaStemOf('data:image/svg+xml')).toBeNull();
		expect(mediaStemOf('/r2/site-1/sans-extension')).toBeNull();
	});
});
