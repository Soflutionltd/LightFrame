import { describe, expect, it } from 'vitest';
import { isAdminChromePath } from './admin-chrome';

describe('pages au style du back-office', () => {
	it('couvrent l’administration, la connexion et les invitations', () => {
		for (const path of ['/app', '/admin/login', '/invitation/abc', '/setup']) expect(isAdminChromePath(path)).toBe(true);
	});

	it('couvrent la page publique d’une comparaison de vitesse partagée, qui montre un rapport du back-office', () => {
		expect(isAdminChromePath('/lf-speed/abc')).toBe(true);
	});

	it('laissent le site public à son style', () => {
		for (const path of ['/', '/blog', '/oeuvres/ice', '/invitations-presse', '/application']) expect(isAdminChromePath(path)).toBe(false);
	});
});
