import { describe, expect, it } from 'vitest';
import { m } from '#lib/paraglide/messages.js';
import { authErrorText } from './auth-errors.js';

describe('authErrorText', () => {
	it('traduit les codes connus de Better Auth', () => {
		expect(authErrorText({ code: 'INVALID_EMAIL_OR_PASSWORD', message: 'Invalid email or password', status: 401 })).toBe(
			m.auth_err_credentials()
		);
		expect(authErrorText({ code: 'INVALID_USERNAME_OR_PASSWORD', message: 'Invalid username or password', status: 401 })).toBe(
			m.auth_err_credentials()
		);
		expect(authErrorText({ code: 'USERNAME_IS_ALREADY_TAKEN', message: 'Username is already taken' })).toBe(
			m.auth_err_username_taken()
		);
		expect(authErrorText({ code: 'EMAIL_NOT_VERIFIED', message: 'Email not verified', status: 403 })).toBe(
			m.auth_err_email_not_verified()
		);
		expect(authErrorText({ code: 'INVALID_OTP', message: 'Invalid OTP' })).toBe(m.auth_err_code_invalid());
		expect(authErrorText({ code: 'OTP_EXPIRED', message: 'OTP expired' })).toBe(m.auth_err_code_expired());
		expect(authErrorText({ code: 'TOO_MANY_ATTEMPTS', message: 'Too many attempts' })).toBe(m.auth_err_too_many_codes());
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
