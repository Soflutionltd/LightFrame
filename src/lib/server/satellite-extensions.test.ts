import { describe, expect, it } from 'vitest';
import {
	fetchSatelliteManifest,
	resolveSatelliteManifestUrl,
	screensFromSatelliteManifest
} from './satellite-extensions.js';
import { ExtensionManifestError } from '#lib/extensions/contract.js';

describe('satellite extension manifest installer', () => {
	it('builds same-origin .well-known manifest URLs and rejects cross-origin or traversal paths', () => {
		expect(resolveSatelliteManifestUrl('https://site.example', '/admin/crm')).toEqual({
			mountPath: '/admin/crm',
			manifestUrl: 'https://site.example/admin/crm/.well-known/lightframe-extension.json'
		});
		expect(resolveSatelliteManifestUrl('https://site.example', '/admin/crm/')).toEqual({
			mountPath: '/admin/crm',
			manifestUrl: 'https://site.example/admin/crm/.well-known/lightframe-extension.json'
		});
		expect(() => resolveSatelliteManifestUrl('https://site.example', 'https://evil.example/ext')).toThrow(
			ExtensionManifestError
		);
		expect(() => resolveSatelliteManifestUrl('https://site.example', '//evil.example/ext')).toThrow(
			ExtensionManifestError
		);
		expect(() => resolveSatelliteManifestUrl('https://site.example', '/admin/../secret')).toThrow(
			ExtensionManifestError
		);
	});

	it('fetches, validates, and converts a satellite manifest into linked screens', async () => {
		const fakeFetch: typeof fetch = async (input) => {
			expect(String(input)).toBe('https://site.example/admin/crm/.well-known/lightframe-extension.json');
			return new Response(
				JSON.stringify({
					apiVersion: 1,
					id: 'crm-lite',
					name: 'CRM',
					version: '1.0.0',
					description: 'Gestion clients.',
					author: 'MonApp',
					mode: 'satellite',
					permissions: ['site:read', 'collections:write'],
					screens: [
						{ label: 'Clients', path: '/admin/crm' },
						{ label: 'Paramètres CRM', path: '/admin/crm/settings', sidebar: false }
					]
				}),
				{ status: 200, headers: { 'content-type': 'application/json' } }
			);
		};

		const result = await fetchSatelliteManifest('https://site.example', '/admin/crm', fakeFetch);
		expect(result.manifest.id).toBe('crm-lite');
		expect(result.screens).toEqual([
			{ label: 'Clients', path: '/admin/crm' },
			{ label: 'Paramètres CRM', path: '/admin/crm/settings', sidebar: false }
		]);
	});

	it('rejects compiled manifests when installing as a satellite', () => {
		expect(() =>
			screensFromSatelliteManifest(
				{
					apiVersion: 1,
					id: 'compiled-only',
					name: 'Compiled',
					version: '1.0.0',
					description: 'Test',
					author: 'Test',
					mode: 'compiled',
					permissions: []
				},
				'/admin/compiled'
			)
		).toThrow(ExtensionManifestError);
	});
});
