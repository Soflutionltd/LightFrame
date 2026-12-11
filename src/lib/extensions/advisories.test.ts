import { describe, expect, it } from 'vitest';
import { buildCentralAdvisories, matchesVersionRange, matchingAdvisories, type ExtensionSecurityAdvisory } from './advisories';

describe('central extension security advisories', () => {
	it('évalue les plages SemVer simples et composées', () => {
		expect(matchesVersionRange('1.2.3', '*')).toBe(true);
		expect(matchesVersionRange('1.2.3', '=1.2.3')).toBe(true);
		expect(matchesVersionRange('1.2.3', '<1.2.4')).toBe(true);
		expect(matchesVersionRange('1.2.4', '<1.2.4')).toBe(false);
		expect(matchesVersionRange('1.3.0', '>=1.0.0 <1.4.0')).toBe(true);
		expect(matchesVersionRange('1.4.0', '>=1.0.0 <1.4.0')).toBe(false);
		expect(matchesVersionRange('2.0.0', '<=1.9.9')).toBe(false);
	});

	it('repère les alertes centrales indépendamment du manifeste de l’extension', () => {
		const advisories: ExtensionSecurityAdvisory[] = [
			{
				id: 'LF-ADV-2026-001',
				extensionId: 'booking',
				affectedRange: '<1.3.0',
				severity: 'critical',
				summary: 'Missing CSRF check on booking webhook',
				fixedIn: '1.3.0'
			}
		];
		expect(matchingAdvisories('booking', '1.2.5', advisories)).toHaveLength(1);
		expect(matchingAdvisories('booking', '1.3.0', advisories)).toEqual([]);
		expect(matchingAdvisories('crm', '1.2.5', advisories)).toEqual([]);
	});

	it('charge proprement les alertes urgentes depuis une variable JSON', () => {
		const parsed = buildCentralAdvisories(
			JSON.stringify([
				{
					id: 'LF-ADV-2026-002',
					extensionId: 'CRM',
					affectedRange: '<=2.1.0',
					severity: 'high',
					summary: 'XSS in note preview',
					fixedIn: '2.1.1'
				}
			])
		);
		expect(matchingAdvisories('crm', '2.1.0', parsed)).toHaveLength(1);
		expect(buildCentralAdvisories('{json cassé')).toEqual([]);
	});
});
