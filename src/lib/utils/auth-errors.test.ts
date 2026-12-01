import { describe, expect, it } from 'vitest';
import { m } from '#lib/paraglide/messages.js';
import { authErrorText } from './auth-errors.js';

describe('authErrorText', () => {
	it('traduit les codes connus de Better Auth', () => {
		expect(authErrorText({ code: 'INVALID_EMAIL_OR_PASSWORD', message: 'Invalid email or password', status: 401 })).toBe(
			m.auth_err_credentials()
		);
		expect(authErrorText({ code: 'INVALID_CODE', message: 'Invalid code' })).toBe(m.auth_err_code_invalid());
	});

	it('garde le message déjà traduit de nos propres règles serveur', () => {
		expect(authErrorText({ code: 'LOGIN_LOCKED', message: 'Message du serveur', status: 429 })).toBe('Message du serveur');
	});

	it('limite de requêtes sans code', () => {
		expect(authErrorText({ status: 429, message: 'Too many requests' })).toBe(m.auth_err_rate_limited());
	});

	it("n'affiche jamais un message brut inconnu", () => {
		expect(authErrorText({ code: 'SOMETHING_NEW', message: 'Raw English' })).toBe(m.auth_err_generic());
		expect(authErrorText(null)).toBe(m.auth_err_generic());
	});
});
