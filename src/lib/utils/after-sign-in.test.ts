import { describe, expect, it } from 'vitest';
import { afterSignInPath } from './after-sign-in';

const TOKEN = 'a'.repeat(43);

describe('page après la connexion', () => {
	it('suit le lien de transfert du super administrateur', () => {
		expect(afterSignInPath(new URLSearchParams({ next: `/super-admin/${TOKEN}` }))).toBe(`/super-admin/${TOKEN}`);
	});

	it('suit la page de consentement Hub /admin/hub-connect', () => {
		expect(afterSignInPath(new URLSearchParams({ next: '/admin/hub-connect' }))).toBe('/admin/hub-connect');
	});

	it('refuse toute autre adresse, interne ou externe', () => {
		for (const next of ['https://exemple.com', '//exemple.com', '/app/sites/1', `/super-admin/${TOKEN}/../x`, `/super-admin/${TOKEN}?x=1`]) {
			expect(afterSignInPath(new URLSearchParams({ next }))).toBe('/app');
		}
		expect(afterSignInPath(new URLSearchParams())).toBe('/app');
	});
});
