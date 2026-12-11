import { describe, expect, it } from 'vitest';
import {
	fetchSatelliteManifest,
	probeSatelliteManifest,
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
		expect(result.screens).toHaveLength(2);
		expect(result.screens[0]).toMatchObject({
			label: 'Clients',
			path: '/admin/crm',
			version: '1.0.0',
			manifestPath: '/admin/crm',
			extensionId: 'crm-lite',
			author: 'MonApp',
			description: 'Gestion clients.'
		});
		expect(result.screens[0].installedAt).toBeTruthy();
		expect(result.screens[0].approvedPermissions).toEqual(['site:read', 'collections:write']);
		expect(result.screens[1]).toMatchObject({
			label: 'Paramètres CRM',
			path: '/admin/crm/settings',
			sidebar: false,
			version: '1.0.0',
			manifestPath: '/admin/crm',
			extensionId: 'crm-lite'
		});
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

	it('probes satellite manifests cleanly for health scoring (ok, missing, unreachable)', async () => {
		const missing = await probeSatelliteManifest(
			'https://site.example',
			'/admin/catalogue',
			async () => new Response('Not found', { status: 404 })
		);
		expect(missing).toEqual({ status: 'missing' });

		const serverError = await probeSatelliteManifest(
			'https://site.example',
			'/admin/catalogue',
			async () => new Response('Error', { status: 502 })
		);
		expect(serverError).toEqual({ status: 'unreachable', httpStatus: 502 });

		const ok = await probeSatelliteManifest(
			'https://site.example',
			'/admin/catalogue',
			async () =>
				new Response(
					JSON.stringify({
						apiVersion: 1,
						id: 'catalogue',
						name: 'Catalogue',
						version: '1.2.0',
						description: 'Catalogue produits',
						author: 'MonApp',
						mode: 'satellite',
						permissions: ['site:read'],
						screens: [{ label: 'Catalogue', path: '/admin/catalogue' }],
						updatedAt: '2026-12-01'
					}),
					{ status: 200, headers: { 'content-type': 'application/json' } }
				)
		);
		expect(ok.status).toBe('ok');
		if (ok.status === 'ok') {
			expect(ok.manifest.version).toBe('1.2.0');
			expect(ok.manifest.updatedAt).toBe('2026-12-01');
			expect(ok.signature).toEqual({ status: 'unsigned' });
		}
	});
});
