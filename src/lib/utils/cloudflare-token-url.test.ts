import { describe, expect, it } from 'vitest';
import { cloudflareTokenTemplateUrl } from './cloudflare-token-url';

describe('cloudflareTokenTemplateUrl', () => {
	it('génère une URL de modèle Cloudflare pré-remplie avec Workers Scripts et D1 en édition', () => {
		const url = new URL(cloudflareTokenTemplateUrl('mon-site'));
		expect(url.origin).toBe('https://dash.cloudflare.com');
		expect(url.searchParams.get('to')).toBe('/:account/api-tokens');
		expect(url.searchParams.get('name')).toBe('LightFrame Updates (mon-site)');
		expect(JSON.parse(url.searchParams.get('permissionGroupKeys') ?? '[]')).toEqual([
			{ key: 'workers_scripts', type: 'edit' },
			{ key: 'd1', type: 'edit' }
		]);
	});

	it('utilise un nom générique sans nom de Worker', () => {
		const url = new URL(cloudflareTokenTemplateUrl('  '));
		expect(url.searchParams.get('name')).toBe('LightFrame Updates');
	});
});
