/**
 * LIGHTFRAME — Erreurs de Better Auth traduites pour l'écran.
 * Les messages bruts de Better Auth sont en anglais : on ne les affiche jamais.
 * Les codes posés par nos propres règles serveur portent déjà un message traduit.
 */
import { m } from '#lib/paraglide/messages.js';

export interface AuthErrorLike {
	code?: string;
	message?: string;
	status?: number;
}

const SERVER_TRANSLATED_CODES = new Set(['LOGIN_LOCKED', 'REGISTRATION_CLOSED']);

export function authErrorText(error: AuthErrorLike | null | undefined): string {
	const code = error?.code;
	if (code && SERVER_TRANSLATED_CODES.has(code) && error?.message) return error.message;
	switch (code) {
		case 'INVALID_EMAIL_OR_PASSWORD':
		case 'INVALID_PASSWORD':
		case 'CREDENTIAL_ACCOUNT_NOT_FOUND':
			return m.auth_err_credentials();
		case 'INVALID_EMAIL':
			return m.auth_email_invalid();
		case 'USER_ALREADY_EXISTS':
		case 'USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL':
			return m.auth_err_account_exists();
		case 'PASSWORD_TOO_SHORT':
		case 'PASSWORD_TOO_LONG':
			return m.auth_err_password_length({ min: 8, max: 128 });
		case 'INVALID_CODE':
		case 'INVALID_BACKUP_CODE':
			return m.auth_err_code_invalid();
		case 'OTP_HAS_EXPIRED':
			return m.auth_err_code_expired();
		case 'TOO_MANY_ATTEMPTS_REQUEST_NEW_CODE':
		case 'ACCOUNT_TEMPORARILY_LOCKED':
			return m.auth_err_too_many_codes();
		case 'INVALID_TWO_FACTOR_COOKIE':
		case 'SESSION_EXPIRED':
			return m.auth_err_session_expired();
	}
	if (error?.status === 429) return m.auth_err_rate_limited();
	return m.auth_err_generic();
}
