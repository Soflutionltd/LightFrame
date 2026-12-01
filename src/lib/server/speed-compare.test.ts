import { describe, expect, it } from 'vitest';
import type { SpeedAudit, SpeedDetail } from '#lib/types/speed.js';
import { compareSpeed } from './speed-compare';

function detail(total: number, requests: number, image: number, thirdParty = 0): SpeedDetail {
	return {
		requests: [],
		weights: [
			{ type: 'total', requests, bytes: total },
			{ type: 'image', requests: 1, bytes: image },
			{ type: 'third-party', requests: 1, bytes: thirdParty }
		],
		findings: [],
		lcp: null
	};
}

function audit(input: { performance: number | null; lcp?: number; cls?: number; range?: { low: number; high: number }; detail?: SpeedDetail | null; version?: string; runs?: number }): SpeedAudit {
	return {
		id: 'x',
		path: '/',
		strategy: 'mobile',
		scores: { performance: input.performance, accessibility: 90, 'best-practices': 100, seo: 80 },
		metrics: {
			...(input.lcp === undefined ? {} : { lcp: { value: input.lcp, display: null, score: null } }),
			...(input.cls === undefined ? {} : { cls: { value: input.cls, display: null, score: null } })
		},
		advice: [],
		lighthouseVersion: input.version ?? '13.6.0',
		createdAt: '2026-11-30T10:00:00Z',
		runs: input.runs ?? 3,
		runsTarget: 3,
		range: input.range ?? null,
		pinnedLabel: null,
		detail: input.detail === undefined ? detail(1_000_000, 40, 600_000) : input.detail,
		hasReport: true
	};
}

describe('compareSpeed', () => {
	it('dit B meilleur quand sa note monte, son LCP baisse et son poids baisse nettement', () => {
		const result = compareSpeed(audit({ performance: 60, lcp: 4000 }), audit({ performance: 95, lcp: 1200, detail: detail(400_000, 20, 200_000) }));
		expect(result.scores.performance).toEqual({ a: 60, b: 95, delta: 35, verdict: 'better' });
		expect(result.metrics.lcp).toEqual({ a: 4000, b: 1200, delta: -2800, verdict: 'better' });
		expect(result.bytes).toMatchObject({ delta: -600_000, verdict: 'better' });
		expect(result.requests).toMatchObject({ a: 40, b: 20, verdict: 'better' });
		expect(result.lines).toEqual([
			{ code: 'score', verdict: 'better', points: 35 },
			{ code: 'lcp', verdict: 'better', ms: 2800 },
			{ code: 'weight', verdict: 'better', bytes: 600_000 }
		]);
		expect(result.warnings).toEqual([]);
	});

	it('dit B moins bon dans l’autre sens', () => {
		const result = compareSpeed(audit({ performance: 95, lcp: 1200 }), audit({ performance: 60, lcp: 4000 }));
		expect(result.scores.performance.verdict).toBe('worse');
		expect(result.metrics.lcp.verdict).toBe('worse');
	});

	it('tient pour équivalent un écart dans le bruit d’une mesure', () => {
		const result = compareSpeed(audit({ performance: 90, lcp: 2000, cls: 0.02 }), audit({ performance: 92, lcp: 2150, cls: 0.025, detail: detail(1_040_000, 41, 600_000) }));
		expect(result.scores.performance.verdict).toBe('equal');
		expect(result.metrics.lcp.verdict).toBe('equal');
		expect(result.metrics.cls.verdict).toBe('equal');
		expect(result.bytes.verdict).toBe('equal');
		expect(result.lines.map((line) => line.verdict)).toEqual(['equal', 'equal', 'equal']);
	});

	it('élargit la marge de la note à la variation observée entre les passages', () => {
		const steady = compareSpeed(audit({ performance: 80 }), audit({ performance: 88 }));
		expect(steady.scores.performance.verdict).toBe('better');
		// Une analyse dont les passages vont de 78 à 90 ne permet pas de conclure sur 8 points.
		const noisy = compareSpeed(audit({ performance: 80, range: { low: 78, high: 90 } }), audit({ performance: 88 }));
		expect(noisy.scores.performance.verdict).toBe('equal');
	});

	it('ne conclut rien sans valeur, et le signale', () => {
		const result = compareSpeed(audit({ performance: null, detail: null }), audit({ performance: 90, lcp: 1000 }));
		expect(result.scores.performance).toEqual({ a: null, b: 90, delta: null, verdict: 'unknown' });
		expect(result.metrics.lcp.verdict).toBe('unknown');
		expect(result.bytes.verdict).toBe('unknown');
		expect(result.lines).toEqual([]);
		expect(result.warnings).toEqual(['no-detail']);
	});

	it('avertit quand les deux mesures ne sont pas faites dans les mêmes conditions', () => {
		const result = compareSpeed(audit({ performance: 90, version: '12.8.2', runs: 1 }), audit({ performance: 90 }));
		expect(result.warnings).toEqual(['lighthouse-version', 'runs']);
	});

	it('ne liste que les types de fichiers présents d’un côté au moins, et sépare les services tiers', () => {
		const result = compareSpeed(audit({ performance: 90, detail: detail(1_000_000, 40, 600_000, 300_000) }), audit({ performance: 90, detail: detail(1_000_000, 40, 0, 0) }));
		expect(result.weights).toEqual([{ type: 'image', a: 600_000, b: 0, delta: -600_000, verdict: 'better' }]);
		expect(result.thirdPartyBytes).toMatchObject({ a: 300_000, b: 0, verdict: 'better' });
	});
});
