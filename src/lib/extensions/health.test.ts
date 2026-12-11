import { describe, expect, it } from 'vitest';
import {
	evaluateBuiltInHealth,
	evaluateCoreHealth,
	evaluateSatelliteHealth,
	scoreToLevel
} from './health.js';
import type { LightFrameExtensionPackageManifest } from './contract.js';

const NOW = Date.parse('2026-12-10T12:00:00.000Z');

const baseManifest: LightFrameExtensionPackageManifest = {
	apiVersion: 1,
	id: 'catalogue',
	name: 'Catalogue',
	version: '1.0.0',
	description: 'Catalogue produits',
	author: 'MonApp',
	mode: 'satellite',
	permissions: ['site:read'],
	screens: [{ label: 'Catalogue', path: '/admin/catalogue' }],
	updatedAt: '2026-11-20'
};

describe('extension health scoring', () => {
	it('maps scores to healthy / warning / critical thresholds', () => {
		expect(scoreToLevel(100)).toBe('healthy');
		expect(scoreToLevel(80)).toBe('healthy');
		expect(scoreToLevel(79)).toBe('warning');
		expect(scoreToLevel(50)).toBe('warning');
		expect(scoreToLevel(49)).toBe('critical');
		expect(scoreToLevel(0)).toBe('critical');
	});

	it('scores LightFrame core at 100 when up to date and auto-update is enabled', () => {
		const health = evaluateCoreHealth({
			installedVersion: '1.9.0',
			latestVersion: '1.9.0',
			autoUpdate: true,
			lastRunFailed: false
		});
		expect(health.score).toBe(100);
		expect(health.level).toBe('healthy');
		expect(health.reasons).toEqual([{ code: 'up_to_date', penalty: 0 }]);
	});

	it('penalizes LightFrame core on update lag, failed run and disabled auto-update', () => {
		const minor = evaluateCoreHealth({
			installedVersion: '1.9.0',
			latestVersion: '1.10.0',
			autoUpdate: true,
			lastRunFailed: false
		});
		expect(minor.score).toBe(75);
		expect(minor.level).toBe('warning');
		expect(minor.reasons.map((r) => r.code)).toEqual(['update_minor']);

		const critical = evaluateCoreHealth({
			installedVersion: '1.9.0',
			latestVersion: '2.0.0',
			autoUpdate: false,
			lastRunFailed: true
		});
		expect(critical.score).toBe(30);
		expect(critical.level).toBe('critical');
		expect(critical.reasons.map((r) => r.code)).toEqual([
			'update_major',
			'last_update_failed',
			'auto_update_off'
		]);
	});

	it('evaluates built-in extensions with core version lag and staleness thresholds', () => {
		const coreOk = evaluateCoreHealth({
			installedVersion: '1.9.0',
			latestVersion: '1.9.0',
			autoUpdate: false,
			lastRunFailed: false
		});
		const fresh = evaluateBuiltInHealth({
			coreHealth: coreOk,
			updatedAt: '2026-12-01',
			now: NOW
		});
		expect(fresh.score).toBe(100);
		expect(fresh.reasons).toEqual([{ code: 'up_to_date', penalty: 0 }]);

		const stale12m = evaluateBuiltInHealth({
			coreHealth: coreOk,
			updatedAt: '2025-10-01',
			now: NOW
		});
		expect(stale12m.score).toBe(75);
		expect(stale12m.reasons.map((r) => r.code)).toEqual(['stale_12m']);

		const stale24m = evaluateBuiltInHealth({
			coreHealth: coreOk,
			updatedAt: '2024-01-01',
			now: NOW
		});
		expect(stale24m.score).toBe(60);
		expect(stale24m.reasons.map((r) => r.code)).toEqual(['stale_24m']);
	});

	it('scores a healthy up-to-date satellite extension at 100', () => {
		const health = evaluateSatelliteHealth({
			coreVersion: '1.9.0',
			storedVersion: '1.0.0',
			storedInstalledAt: '2026-12-01T10:00:00.000Z',
			probe: { status: 'ok', manifest: baseManifest },
			now: NOW
		});
		expect(health.score).toBe(100);
		expect(health.level).toBe('healthy');
	});

	it('flags missing version and missing manifest on legacy linked screens', () => {
		const health = evaluateSatelliteHealth({
			coreVersion: '1.9.0',
			probe: { status: 'missing' },
			now: NOW
		});
		expect(health.score).toBe(55);
		expect(health.level).toBe('warning');
		expect(health.reasons.map((r) => r.code)).toEqual(['version_missing', 'manifest_missing']);
	});

	it('flags security advisories, deprecation, core incompatibility and pending updates', () => {
		const health = evaluateSatelliteHealth({
			coreVersion: '1.9.0',
			storedVersion: '1.0.0',
			storedInstalledAt: '2026-01-01T00:00:00.000Z',
			probe: {
				status: 'ok',
				manifest: {
					...baseManifest,
					version: '1.1.0',
					minCoreVersion: '2.0.0',
					deprecated: true,
					securityAdvisories: ['CVE-2026-0001'],
					updatedAt: '2025-01-01'
				}
			},
			now: NOW
		});
		expect(health.score).toBe(0);
		expect(health.level).toBe('critical');
		expect(health.reasons.map((r) => r.code)).toEqual([
			'update_minor',
			'deprecated',
			'security_advisory',
			'incompatible_core',
			'stale_12m'
		]);
	});

	it('flags unreachable manifests with HTTP status detail', () => {
		const health = evaluateSatelliteHealth({
			coreVersion: '1.9.0',
			storedVersion: '1.0.0',
			storedInstalledAt: '2026-12-01T00:00:00.000Z',
			probe: { status: 'unreachable', httpStatus: 503 },
			now: NOW
		});
		expect(health.score).toBe(65);
		expect(health.reasons).toEqual([{ code: 'manifest_unreachable', penalty: 35, detail: '503' }]);
	});

	it('penalizes invalid signatures critically and unsigned manifests lightly', () => {
		const unsigned = evaluateSatelliteHealth({
			coreVersion: '1.9.0',
			storedVersion: '1.0.0',
			probe: { status: 'ok', manifest: baseManifest, signature: { status: 'unsigned' } },
			now: NOW
		});
		expect(unsigned.score).toBe(90);
		expect(unsigned.level).toBe('healthy');
		expect(unsigned.reasons.map((r) => r.code)).toEqual(['signature_missing']);

		const invalid = evaluateSatelliteHealth({
			coreVersion: '1.9.0',
			storedVersion: '1.0.0',
			probe: {
				status: 'ok',
				manifest: baseManifest,
				signature: { status: 'invalid', reason: 'invalid_signature', keyId: 'k1' }
			},
			now: NOW
		});
		expect(invalid.score).toBe(40);
		expect(invalid.level).toBe('critical');
		expect(invalid.reasons.map((r) => r.code)).toEqual(['signature_invalid']);
	});

	it('detects privilege escalation, future dates, and central security advisories', () => {
		const health = evaluateSatelliteHealth({
			coreVersion: '1.9.0',
			extensionId: 'catalogue',
			storedVersion: '1.0.0',
			approvedPermissions: ['site:read'],
			centralAdvisories: [
				{
					id: 'LF-ADV-2026-01',
					extensionId: 'catalogue',
					affectedRange: '<1.2.0',
					severity: 'critical',
					summary: 'Auth bypass'
				}
			],
			probe: {
				status: 'ok',
				manifest: {
					...baseManifest,
					permissions: ['site:read', 'pages:write'],
					updatedAt: '2099-01-01'
				},
				signature: { status: 'valid', keyId: 'k1', signedAt: '2026-12-01T00:00:00Z' }
			},
			now: NOW
		});
		expect(health.level).toBe('critical');
		expect(health.reasons.map((r) => r.code)).toEqual([
			'privilege_escalation',
			'central_advisory',
			'future_date'
		]);
	});

	it('applies central advisories and future-date checks to built-in extensions too', () => {
		const coreOk = evaluateCoreHealth({
			installedVersion: '1.9.0',
			latestVersion: '1.9.0',
			autoUpdate: true,
			lastRunFailed: false
		});
		const health = evaluateBuiltInHealth({
			coreHealth: coreOk,
			extensionId: 'shop',
			version: '1.0.0',
			updatedAt: '2099-05-01',
			centralAdvisories: [
				{
					id: 'LF-ADV-SHOP-1',
					extensionId: 'shop',
					affectedRange: '<=1.0.0',
					severity: 'critical',
					summary: 'Price rounding flaw'
				}
			],
			now: NOW
		});
		expect(health.level).toBe('critical');
		expect(health.reasons.map((r) => r.code)).toEqual(['central_advisory', 'future_date']);
	});
});
