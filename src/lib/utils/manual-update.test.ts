import { describe, expect, it } from 'vitest';
import {
	buildManualUpdateCommand,
	buildReleaseArchiveLinks,
	hasAvailableAdminUpdate,
	needsManualUpdateAttention,
	type AdminUpdateSummary
} from './manual-update.js';

function baseSummary(overrides: Partial<AdminUpdateSummary> = {}): AdminUpdateSummary {
	return {
		installed: '1.2.0',
		latest: {
			version: '1.3.0',
			name: 'v1.3.0',
			notes: 'Notes',
			publishedAt: '2026-12-10T10:00:00Z',
			url: 'https://github.com/Soflutionltd/lightframe-releases/releases/tag/v1.3.0',
			archiveName: 'lightframe-v1.3.0.zip',
			archiveUrl: 'https://github.com/Soflutionltd/lightframe-releases/releases/download/v1.3.0/lightframe-v1.3.0.zip'
		},
		latestNotes: null,
		kind: 'minor',
		mode: 'manual',
		autoUpdate: false,
		canUpdate: true,
		writable: true,
		selfUpdateConfig: {
			source: 'none',
			hasEnvAccountId: true,
			hasEnvWorkerName: true,
			accountId: '4fbe21cb1985930fcedf8382b4f73b54',
			workerName: 'mon-site'
		},
		activeRun: null,
		...overrides
	};
}

describe('manual-update helpers', () => {
	it('construit la commande de mise à jour locale avec le nom d’archive normalisé', () => {
		expect(buildManualUpdateCommand('1.4.2')).toBe(
			'unzip lightframe-v1.4.2.zip -d lightframe-v1.4.2 && cp wrangler.toml lightframe-v1.4.2/ && cd lightframe-v1.4.2 && node install.mjs'
		);
	});

	it('construit les liens officiels de téléchargement de l’archive', () => {
		expect(buildReleaseArchiveLinks('1.4.2')).toEqual({
			archiveName: 'lightframe-v1.4.2.zip',
			archiveUrl: 'https://github.com/Soflutionltd/lightframe-releases/releases/download/v1.4.2/lightframe-v1.4.2.zip'
		});
	});

	it('affiche l’indicateur uniquement si une version est disponible ou en cours pour un admin', () => {
		expect(hasAvailableAdminUpdate(null)).toBe(false);
		expect(hasAvailableAdminUpdate(baseSummary({ canUpdate: false }))).toBe(false);
		expect(hasAvailableAdminUpdate(baseSummary({ kind: null }))).toBe(false);
		expect(hasAvailableAdminUpdate(baseSummary())).toBe(true);
		expect(
			hasAvailableAdminUpdate(
				baseSummary({
					kind: null,
					activeRun: {
						id: 1,
						status: 'in_progress',
						conclusion: null,
						createdAt: '2026-12-10T10:05:00Z',
						url: 'https://github.com/Soflutionltd/lightframe-releases/releases/tag/v1.3.0'
					}
				})
			)
		).toBe(true);
	});

	it('distingue les mises à jour qui requièrent une action manuelle', () => {
		expect(needsManualUpdateAttention(baseSummary({ mode: 'manual', autoUpdate: false }))).toBe(true);
		expect(needsManualUpdateAttention(baseSummary({ mode: 'self', autoUpdate: false }))).toBe(true);
		expect(needsManualUpdateAttention(baseSummary({ mode: 'self', autoUpdate: true, kind: 'major' }))).toBe(true);
		expect(needsManualUpdateAttention(baseSummary({ mode: 'self', autoUpdate: true, kind: 'minor' }))).toBe(false);
	});
});
