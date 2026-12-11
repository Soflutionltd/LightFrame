/**
 * LIGHTFRAME - Sécurité : ce qui est journalisé à partir d'une réponse, et ce qui exige la 2FA.
 */
import type { SecurityEventKind } from '#lib/types/security.js';
import { isAdminCmsPath } from '#lib/server/mono-admin.js';
import { LOGIN_LOCKED_CODE } from './events.js';

const TWO_FACTOR_VERIFY = ['/two-factor/verify-totp', '/two-factor/verify-otp', '/two-factor/verify-backup-code'];

/** Chemins de Better Auth (après /api/auth) dont la réponse est journalisée. */
export const AUDITED_AUTH_PATHS = [
	'/sign-in/email',
	'/sign-in/username',
	'/sign-up/email',
	...TWO_FACTOR_VERIFY,
	'/two-factor/disable',
	'/change-password',
	'/change-email',
	'/revoke-sessions',
	'/revoke-other-sessions'
];

/** Chemins pour lesquels il faut connaître le compte connecté avant la réponse. */
export function authPathNeedsSession(authPath: string): boolean {
	return authPath !== '/sign-in/email' && authPath !== '/sign-in/username' && authPath !== '/sign-up/email';
}

export function classifyAuthResponse(input: {
	authPath: string;
	status: number;
	body: Record<string, unknown> | null;
	/** Compte connecté sans 2FA qui valide son premier code : c'est une activation, pas une connexion. */
	enablingTwoFactor: boolean;
}): SecurityEventKind | null {
	const { authPath, status, body } = input;
	if (!AUDITED_AUTH_PATHS.includes(authPath)) return null;
	if (status === 429) return body?.code === LOGIN_LOCKED_CODE ? 'login_locked' : 'rate_limited';
	const ok = status >= 200 && status < 300;
	if (authPath === '/sign-in/email' || authPath === '/sign-in/username') {
		if (ok) return body?.twoFactorRedirect === true ? 'login_2fa_pending' : 'login_success';
		return status === 401 || status === 403 ? 'login_failed' : null;
	}
	if (TWO_FACTOR_VERIFY.includes(authPath)) {
		if (ok) return input.enablingTwoFactor ? 'twofa_enabled' : 'login_success';
		return status >= 400 && status < 500 ? 'twofa_failed' : null;
	}
	if (!ok) return null;
	switch (authPath) {
		case '/two-factor/disable':
			return 'twofa_disabled';
		case '/change-password':
			return 'password_changed';
		case '/change-email':
			return 'email_changed';
		case '/sign-up/email':
			return 'account_created';
		default:
			return 'sessions_revoked';
	}
}

export function classifyAppResponse(input: { pathname: string; method: string; status: number }): SecurityEventKind | null {
	const { pathname, method, status } = input;
	// Mesure d'audience (site et application) : le journal de sécurité garde l'adresse IP, que ces
	// points d'envoi promettent de ne jamais enregistrer. Leurs refus n'y entrent donc pas.
	if (pathname === '/api/collect' || pathname.startsWith('/api/collect/')) return null;
	const ok = status >= 200 && status < 300;
	if (pathname === '/api/settings/api-keys' && method === 'POST' && ok) return 'api_key_created';
	if (pathname.startsWith('/api/settings/api-keys/') && method === 'DELETE' && ok) return 'api_key_revoked';
	if (status === 415) return 'upload_refused';
	if (status === 429) return 'rate_limited';
	if (status === 403 && (pathname.startsWith('/api/') || pathname === '/app' || pathname.startsWith('/app/') || isAdminCmsPath(pathname))) {
		return 'access_denied';
	}
	return null;
}

const TWO_FACTOR_EXEMPT_API = [
	'/api/auth/',
	'/api/collect',
	'/api/internal/',
	'/api/lightframe/status',
	'/api/mobile/v1/pair/exchange',
	'/api/mobile/v1/auth/refresh',
	'/api/mobile/v1/auth/logout',
	'/api/presence/client.js',
	'/api/v1/'
];

/**
 * Espaces réservés aux comptes protégés par la double authentification. Les points d'API publics
 * (mesure d'audience, statut, API par clé) et la configuration de la 2FA elle-même restent ouverts.
 */
export function requiresTwoFactor(pathname: string, mono: boolean): boolean {
	if (pathname === '/app' || pathname.startsWith('/app/')) return true;
	if (pathname.startsWith('/api/')) return !TWO_FACTOR_EXEMPT_API.some((prefix) => pathname.startsWith(prefix));
	return mono && isAdminCmsPath(pathname);
}
