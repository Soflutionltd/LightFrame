import { describe, expect, it } from 'vitest';
import {
	auditExtensionSource,
	checkVersionBump,
	detectPrivilegeEscalation,
	validateReleaseDate
} from './security-audit';

describe('auditExtensionSource', () => {
	it('accepte un code d’extension propre sans secret ni eval', () => {
		const report = auditExtensionSource([
			{ path: 'src/index.ts', content: 'export const version = "1.0.0";\nexport function run(x: number) { return x + 1; }' }
		]);
		expect(report.ok).toBe(true);
		expect(report.findings).toEqual([]);
	});

	it('bloque un secret codé en dur (clé API ou clé privée)', () => {
		const report = auditExtensionSource([
			{ path: 'src/config.ts', content: 'const apiKey = "re_1234567890abcdefghijklmnop";' },
			{ path: 'src/key.ts', content: '-----BEGIN PRIVATE KEY-----\nabc\n-----END PRIVATE KEY-----' }
		]);
		expect(report.ok).toBe(false);
		expect(report.findings.map((f) => f.rule)).toEqual(['hardcoded_secret', 'hardcoded_secret']);
	});

	it('bloque eval() et new Function() dans le code d’extension', () => {
		const report = auditExtensionSource([
			{ path: 'src/runner.ts', content: 'export const run = (src: string) => eval(src);' },
			{ path: 'src/fn.ts', content: 'export const build = (src: string) => new Function("return " + src);' }
		]);
		expect(report.ok).toBe(false);
		expect(report.findings.map((f) => f.rule)).toEqual(['dynamic_code_execution', 'dynamic_code_execution']);
	});
});

describe('detectPrivilegeEscalation', () => {
	it('signale un ajout de permission, de route publique ou d’endpoint IA', () => {
		const report = detectPrivilegeEscalation(
			{
				permissions: ['site:read'],
				publicRoutes: ['/booking'],
				aiToolsEndpoints: ['/admin/booking/api/ai-tools']
			},
			{
				permissions: ['site:read', 'pages:write'],
				publicRoutes: ['/booking', '/booking/checkout'],
				aiToolsEndpoint: '/admin/booking/api/ai-tools',
				sections: [{ kind: 'engine', label: 'Engine', path: '/admin/booking/engine', aiToolsEndpoint: '/admin/booking/api/engine-ai' }]
			}
		);
		expect(report.escalated).toBe(true);
		expect(report.addedPermissions).toEqual(['pages:write']);
		expect(report.addedRoutes).toEqual(['/booking/checkout']);
		expect(report.addedAiEndpoints).toEqual(['/admin/booking/api/engine-ai']);
		expect(report.requiresMajorBump).toBe(true);
	});

	it('reste calme quand aucune nouvelle capacité n’est ajoutée', () => {
		const report = detectPrivilegeEscalation(
			{ permissions: ['site:read', 'pages:read'], publicRoutes: ['/booking'], aiToolsEndpoints: [] },
			{ permissions: ['site:read'], publicRoutes: ['/booking'] }
		);
		expect(report.escalated).toBe(false);
		expect(report.requiresMajorBump).toBe(false);
	});
});

describe('checkVersionBump', () => {
	it('refuse une version identique ou inférieure', () => {
		expect(checkVersionBump('1.2.0', '1.2.0')).toMatchObject({ ok: false, reason: 'not_increased' });
		expect(checkVersionBump('1.2.0', '1.1.9')).toMatchObject({ ok: false, reason: 'not_increased' });
	});

	it('impose une montée majeure quand requireMajor est activé', () => {
		expect(checkVersionBump('1.2.0', '1.3.0', { requireMajor: true })).toMatchObject({
			ok: false,
			reason: 'major_required'
		});
		expect(checkVersionBump('1.2.0', '2.0.0', { requireMajor: true })).toEqual({ ok: true, kind: 'major' });
	});

	it('classe correctement patch, minor et major', () => {
		expect(checkVersionBump('1.2.0', '1.2.1')).toEqual({ ok: true, kind: 'patch' });
		expect(checkVersionBump('1.2.0', '1.3.0')).toEqual({ ok: true, kind: 'minor' });
		expect(checkVersionBump('1.2.0', '2.0.0')).toEqual({ ok: true, kind: 'major' });
	});
});

describe('validateReleaseDate', () => {
	const NOW = Date.parse('2026-12-10T12:00:00Z');

	it('accepte une date passée ou présente', () => {
		expect(validateReleaseDate('2026-12-10', NOW).ok).toBe(true);
		expect(validateReleaseDate('2026-12-10T12:05:00Z', NOW).ok).toBe(true);
	});

	it('refuse une date absente, invalide ou dans le futur', () => {
		expect(validateReleaseDate(undefined, NOW)).toEqual({ ok: false, reason: 'missing' });
		expect(validateReleaseDate('pas-une-date', NOW)).toEqual({ ok: false, reason: 'invalid' });
		expect(validateReleaseDate('2099-01-01', NOW)).toEqual({ ok: false, reason: 'future' });
	});
});
