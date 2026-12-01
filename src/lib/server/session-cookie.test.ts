/**
 * Cookie de session : sans lui, le serveur ne charge pas l'authentification.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { hasSessionCookie } from './session-cookie.js';

const request = (cookie?: string) => new Request('https://site.example/', cookie === undefined ? {} : { headers: { cookie } });

describe('hasSessionCookie', () => {
	it('reconnaît le cookie de session, avec ou sans préfixe sécurisé', () => {
		expect(hasSessionCookie(request('better-auth.session_token=abc.def'))).toBe(true);
		expect(hasSessionCookie(request('lf_locale=fr; __Secure-better-auth.session_token=abc.def'))).toBe(true);
	});

	it('ne voit pas de session chez un visiteur anonyme', () => {
		expect(hasSessionCookie(request())).toBe(false);
		expect(hasSessionCookie(request(''))).toBe(false);
		expect(hasSessionCookie(request('lf_locale=fr; lf_preview=1'))).toBe(false);
	});
});

describe('point d’entrée du serveur', () => {
	// Chargée d'office, l'authentification pèse sur la première réponse de chaque instance du
	// serveur, y compris pour un visiteur anonyme : elle ne s'importe qu'à la demande.
	it('n’importe pas l’authentification d’office', () => {
		const source = readFileSync('src/hooks.server.ts', 'utf8');
		const eager = source.split('\n').filter((line) => /^import (?!type )/.test(line));
		expect(eager.filter((line) => /better-auth|auth-instance|#lib\/auth\.js/.test(line))).toEqual([]);
	});
});
