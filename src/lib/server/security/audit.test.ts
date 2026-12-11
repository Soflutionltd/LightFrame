import { describe, expect, it, vi } from 'vitest';
import { classifyAppResponse, classifyAuthResponse, requiresTwoFactor } from './audit';

vi.mock('#lib/server/site-loader.js', () => ({ isSiteInstance: vi.fn(), resolveAdminPrimarySite: vi.fn() }));

const auth = (authPath: string, status: number, body: Record<string, unknown> | null = null, enablingTwoFactor = false) =>
	classifyAuthResponse({ authPath, status, body, enablingTwoFactor });

describe('classifyAuthResponse', () => {
	it('distingue connexion, code envoyé, échec, blocage par compte et limiteur', () => {
		expect(auth('/sign-in/email', 200, { user: { id: 'u' } })).toBe('login_success');
		expect(auth('/sign-in/email', 200, { twoFactorRedirect: true })).toBe('login_2fa_pending');
		expect(auth('/sign-in/email', 401)).toBe('login_failed');
		expect(auth('/sign-in/email', 429, { code: 'LOGIN_LOCKED' })).toBe('login_locked');
		expect(auth('/sign-in/email', 429, { message: 'Too many requests.' })).toBe('rate_limited');
		expect(auth('/sign-in/email', 400)).toBeNull();
		expect(auth('/sign-in/username', 200, { user: { id: 'u' } })).toBe('login_success');
		expect(auth('/sign-in/username', 200, { twoFactorRedirect: true })).toBe('login_2fa_pending');
		expect(auth('/sign-in/username', 401)).toBe('login_failed');
		expect(auth('/sign-in/username', 429, { code: 'LOGIN_LOCKED' })).toBe('login_locked');
	});

	it('sépare l’activation de la 2FA d’une connexion par code', () => {
		expect(auth('/two-factor/verify-totp', 200, null, true)).toBe('twofa_enabled');
		expect(auth('/two-factor/verify-totp', 200)).toBe('login_success');
		expect(auth('/two-factor/verify-otp', 401)).toBe('twofa_failed');
		expect(auth('/two-factor/verify-backup-code', 403)).toBe('twofa_failed');
		expect(auth('/two-factor/verify-totp', 500)).toBeNull();
	});

	it('journalise les changements de compte réussis seulement', () => {
		expect(auth('/two-factor/disable', 200)).toBe('twofa_disabled');
		expect(auth('/two-factor/disable', 400)).toBeNull();
		expect(auth('/change-password', 200)).toBe('password_changed');
		expect(auth('/change-email', 200)).toBe('email_changed');
		expect(auth('/sign-up/email', 200)).toBe('account_created');
		expect(auth('/revoke-other-sessions', 200)).toBe('sessions_revoked');
		expect(auth('/get-session', 200)).toBeNull();
		expect(auth('/sign-out', 200)).toBeNull();
	});
});

describe('classifyAppResponse', () => {
	it('repère clés d’API, fichiers refusés, accès refusés et limiteur', () => {
		expect(classifyAppResponse({ pathname: '/api/settings/api-keys', method: 'POST', status: 201 })).toBe('api_key_created');
		expect(classifyAppResponse({ pathname: '/api/settings/api-keys/k1', method: 'DELETE', status: 200 })).toBe('api_key_revoked');
		expect(classifyAppResponse({ pathname: '/api/sites/s/media', method: 'POST', status: 415 })).toBe('upload_refused');
		expect(classifyAppResponse({ pathname: '/api/sites/s/pages', method: 'POST', status: 403 })).toBe('access_denied');
		expect(classifyAppResponse({ pathname: '/admin/settings', method: 'POST', status: 403 })).toBe('access_denied');
		expect(classifyAppResponse({ pathname: '/contact', method: 'POST', status: 429 })).toBe('rate_limited');
		expect(classifyAppResponse({ pathname: '/oeuvres/x', method: 'GET', status: 403 })).toBeNull();
		expect(classifyAppResponse({ pathname: '/api/sites/s/pages', method: 'GET', status: 200 })).toBeNull();
	});

	it('ne journalise aucun refus de la mesure d’audience, pour ne pas enregistrer d’adresse IP', () => {
		for (const pathname of ['/api/collect', '/api/collect/app']) {
			expect(classifyAppResponse({ pathname, method: 'POST', status: 403 })).toBeNull();
			expect(classifyAppResponse({ pathname, method: 'POST', status: 429 })).toBeNull();
		}
		expect(classifyAppResponse({ pathname: '/api/collection', method: 'POST', status: 403 })).toBe('access_denied');
	});
});

describe('requiresTwoFactor', () => {
	it('protège l’administration et l’API de session, pas les points publics', () => {
		expect(requiresTwoFactor('/app', false)).toBe(true);
		expect(requiresTwoFactor('/app/sites/s/media', false)).toBe(true);
		expect(requiresTwoFactor('/api/sites/s/media', false)).toBe(true);
		expect(requiresTwoFactor('/api/settings/api-keys', false)).toBe(true);
		expect(requiresTwoFactor('/api/linked/session', true)).toBe(true);
		expect(requiresTwoFactor('/api/linked/session', false)).toBe(true);
		expect(requiresTwoFactor('/admin/media', true)).toBe(true);
		expect(requiresTwoFactor('/admin/media', false)).toBe(false);
		expect(requiresTwoFactor('/admin/2fa-setup', true)).toBe(false);
		expect(requiresTwoFactor('/admin/login', true)).toBe(false);
		expect(requiresTwoFactor('/api/auth/two-factor/enable', true)).toBe(false);
		expect(requiresTwoFactor('/api/collect', true)).toBe(false);
		expect(requiresTwoFactor('/api/collect/app', true)).toBe(false);
		expect(requiresTwoFactor('/api/collect/app', false)).toBe(false);
		expect(requiresTwoFactor('/api/v1/sites', true)).toBe(false);
		expect(requiresTwoFactor('/api/internal/security-cron', true)).toBe(false);
		expect(requiresTwoFactor('/api/lightframe/status', true)).toBe(false);
		expect(requiresTwoFactor('/api/presence/client.js', true)).toBe(false);
		expect(requiresTwoFactor('/', true)).toBe(false);
	});
});
