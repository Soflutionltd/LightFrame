import { describe, expect, it } from 'vitest';
import { FIELD_CURVES, MIN_FIELD_SAMPLES, fieldScore, htmlScores, logNormalScore, metricScore } from './speed-score';

describe('logNormalScore', () => {
	// Valeurs attendues par les tests de Lighthouse (`shared/test/statistics-test.js`).
	const params = { p10: 3785, median: 7300 };

	it('reprend la courbe de Lighthouse', () => {
		expect(logNormalScore(params, 7300)).toBe(0.5);
		expect(logNormalScore(params, 3785)).toBe(0.9);
		expect(logNormalScore(params, 0)).toBe(1);
		expect(logNormalScore(params, -1)).toBe(1);
		expect(logNormalScore(params, 1000)).toBeCloseTo(1.0);
		expect(logNormalScore(params, 2500)).toBeCloseTo(0.98);
		expect(logNormalScore(params, 5000)).toBeCloseTo(0.77);
		expect(logNormalScore(params, 7500)).toBeCloseTo(0.48);
		expect(logNormalScore(params, 10000)).toBeCloseTo(0.27);
		expect(logNormalScore(params, 30000)).toBeCloseTo(0.0);
		expect(logNormalScore(params, 1_000_000)).toBe(0);
	});

	it('garde chaque valeur dans sa tranche, de part et d’autre des seuils', () => {
		const lcp = FIELD_CURVES.mobile.lcp;
		expect(logNormalScore(lcp, 2499)).toBeGreaterThanOrEqual(0.9);
		expect(logNormalScore(lcp, 2501)).toBeLessThan(0.9);
		expect(logNormalScore(lcp, 3999)).toBeGreaterThanOrEqual(0.5);
		expect(logNormalScore(lcp, 4001)).toBeLessThan(0.5);
	});
});

describe('metricScore', () => {
	it('arrondit à deux décimales par défaut et relève les notes au-dessus de 0,9', () => {
		const lcp = FIELD_CURVES.mobile.lcp;
		expect(metricScore(lcp, 2500)).toBe(0.9);
		expect(metricScore(lcp, 4000)).toBe(0.5);
		expect(metricScore(lcp, 500)).toBe(1);
	});
});

describe('fieldScore', () => {
	it('note sur 90 : FCP 10, LCP 25, CLS 25, INP 30', () => {
		const score = fieldScore('mobile', { fcp: 1800, lcp: 2500, cls: 0.1, inp: 200, ttfb: 400 }, 100);
		expect(score.score).toBe(90);
		expect(score.metrics.lcp).toEqual({ p75: 2500, score: 90 });
		expect(score.ttfb).toBe(400);
		expect(score.missing).toEqual([]);
	});

	it('pondère comme Lighthouse', () => {
		// FCP 1 (×10), LCP 0,5 (×25), CLS 1 (×25), INP 0,5 (×30) : 62,5 / 90 = 0,69.
		const score = fieldScore('mobile', { fcp: 100, lcp: 4000, cls: 0, inp: 500 }, 100);
		expect(score.score).toBe(69);
	});

	it('utilise les courbes de l’ordinateur, plus exigeantes', () => {
		const values = { fcp: 1600, lcp: 2400, cls: 0.01, inp: 100 };
		const desktop = fieldScore('desktop', values, 100);
		const mobile = fieldScore('mobile', values, 100);
		expect(desktop.metrics.lcp?.score).toBe(50);
		expect(mobile.score ?? 0).toBeGreaterThan(desktop.score ?? 0);
	});

	it('retire le poids d’une mesure absente et la signale', () => {
		const score = fieldScore('mobile', { fcp: 100, lcp: 100, cls: 0 }, 100);
		expect(score.score).toBe(100);
		expect(score.missing).toEqual(['inp']);
	});

	it('ne note pas sous le minimum de visites, ni sans LCP', () => {
		expect(fieldScore('mobile', { lcp: 1000 }, MIN_FIELD_SAMPLES - 1).score).toBeNull();
		expect(fieldScore('mobile', { fcp: 1000, cls: 0 }, 500).score).toBeNull();
		expect(fieldScore('mobile', { lcp: 1000 }, MIN_FIELD_SAMPLES).score).toBe(100);
	});
});

describe('htmlScores', () => {
	it('moyenne pondérée des contrôles applicables, par catégorie', () => {
		const scores = htmlScores([
			{ id: 'image-alt', passed: false, resources: [] },
			{ id: 'document-title', passed: true, resources: [] },
			{ id: 'is-crawlable', passed: true, resources: [] }
		]);
		// Accessibilité : image-alt 10 (échec), document-title 7 : 7 / 17.
		expect(scores.accessibility).toEqual({ score: 41, checked: 2, lighthouseAudits: 58, failed: ['image-alt'] });
		// SEO : is-crawlable 93/23, document-title 1, image-alt 1 (échec).
		expect(scores.seo.score).toBe(83);
		expect(scores['best-practices'].score).toBeNull();
	});

	it('une page non indexable échoue en SEO', () => {
		const passing = ['document-title', 'meta-description', 'http-status-code', 'link-text', 'crawlable-anchors', 'robots-txt', 'image-alt', 'hreflang', 'canonical'] as const;
		const scores = htmlScores([{ id: 'is-crawlable', passed: false, resources: [] }, ...passing.map((id) => ({ id, passed: true, resources: [] }))]);
		expect(scores.seo.score).toBeLessThan(70);
	});
});
