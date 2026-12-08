import { describe, expect, it } from 'vitest';
import { isCrossSiteFormForbidden } from './csrf.js';

const ORIGIN = 'https://site.example';
const FORM = 'application/x-www-form-urlencoded';

function check(path: string, init: { method?: string; origin?: string; type?: string | null }): boolean {
	const headers = new Headers();
	if (init.origin) headers.set('origin', init.origin);
	if (init.type !== null) headers.set('content-type', init.type ?? FORM);
	const url = new URL(path, ORIGIN);
	return isCrossSiteFormForbidden(new Request(url, { method: init.method ?? 'POST', headers }), url);
}

describe('isCrossSiteFormForbidden', () => {
	it('laisse passer un formulaire du site lui-même', () => {
		expect(check('/admin/login', { origin: ORIGIN })).toBe(false);
	});

	it('refuse un formulaire venu d’un autre site, ou sans origine', () => {
		expect(check('/admin/login', { origin: 'https://ailleurs.example' })).toBe(true);
		expect(check('/admin/login', {})).toBe(true);
		expect(check('/admin/login', { type: 'multipart/form-data; boundary=x' })).toBe(true);
		expect(check('/admin/login', { type: null })).toBe(true);
		expect(check('/admin/login', { method: 'DELETE' })).toBe(true);
	});

	it('ne touche ni aux lectures ni aux appels JSON', () => {
		expect(check('/admin/login', { method: 'GET' })).toBe(false);
		expect(check('/api/pages/1', { type: 'application/json' })).toBe(false);
		// Application mobile : JSON, sans en-tête Origin.
		expect(check('/api/collect/app', { type: 'application/json' })).toBe(false);
	});

	it('laisse les assistants échanger leur code depuis leurs serveurs', () => {
		expect(check('/api/auth/oauth2/token', {})).toBe(false);
		expect(check('/api/auth/oauth2/revoke', {})).toBe(false);
		expect(check('/api/auth/oauth2/introspect', {})).toBe(false);
	});

	it('ne fait aucune autre exception dans l’authentification', () => {
		expect(check('/api/auth/oauth2/consent', {})).toBe(true);
		expect(check('/api/auth/sign-in/email', {})).toBe(true);
		expect(check('/api/auth/oauth2/token/', {})).toBe(true);
	});
});
