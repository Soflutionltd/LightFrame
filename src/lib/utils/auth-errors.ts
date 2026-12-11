/**
 * LIGHTFRAME — Erreurs de Better Auth traduites pour l'écran.
 * Les messages bruts de Better Auth sont en anglais : on ne les affiche jamais.
 * Les codes posés par nos propres règles serveur portent déjà un message traduit.
 */
import { m } from '#lib/paraglide/messages.js';
import { MAX_PASSWORD, MIN_PASSWORD, WEAK_PASSWORD_CODE } from '#lib/utils/password-limits.js';
import { MAX_USERNAME, MIN_USERNAME } from '#lib/utils/user-identity.js';

export interface AuthErrorLike {
	code?: string;
	message?: string;
	status?: number;
}

const SERVER_TRANSLATED_CODES = new Set([
	'LOGIN_LOCKED',
	'REGISTRATION_CLOSED',
	'EMAIL_NOT_CONFIGURED',
	'EMAIL_SEND_FAILED',
	'INVALID_USER_IDENTITY'
]);

export function authErrorText(error: AuthErrorLike | null | undefined): string {
	const code = error?.code;
	if (code && SERVER_TRANSLATED_CODES.has(code) && error?.message) return error.message;
	switch (code) {
		case 'INVALID_EMAIL_OR_PASSWORD':
		case 'INVALID_USERNAME_OR_PASSWORD':
		case 'INVALID_PASSWORD':
		case 'CREDENTIAL_ACCOUNT_NOT_FOUND':
			return m.auth_err_credentials();
		case 'INVALID_EMAIL':
			return m.auth_email_invalid();
		case 'USERNAME_IS_ALREADY_TAKEN':
		case 'DISPLAY_USERNAME_IS_ALREADY_TAKEN':
			return m.auth_err_username_taken();
		case 'USERNAME_TOO_SHORT':
		case 'USERNAME_TOO_LONG':
		case 'INVALID_USERNAME':
		case 'INVALID_DISPLAY_USERNAME':
			return m.auth_err_username_invalid({ min: MIN_USERNAME, max: MAX_USERNAME });
		case 'USER_ALREADY_EXISTS':
		case 'USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL':
			return m.auth_err_account_exists();
		case 'PASSWORD_TOO_SHORT':
		case WEAK_PASSWORD_CODE:
			return m.auth_err_password_rules({ min: MIN_PASSWORD });
		case 'PASSWORD_TOO_LONG':
			return m.auth_err_password_length({ min: MIN_PASSWORD, max: MAX_PASSWORD });
		case 'INVALID_CODE':
		case 'INVALID_BACKUP_CODE':
		case 'INVALID_OTP':
			return m.auth_err_code_invalid();
		case 'OTP_HAS_EXPIRED':
		case 'OTP_EXPIRED':
			return m.auth_err_code_expired();
		case 'EMAIL_NOT_VERIFIED':
			return m.auth_err_email_not_verified();
		case 'TOO_MANY_ATTEMPTS':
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
