import type { RequestEvent } from '@sveltejs/kit';
import { APIError } from 'better-auth/api';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { m } from '#lib/paraglide/messages.js';

const changePassword = vi.fn();
const verifySessionPassword = vi.fn();
const recordSecurityEvent = vi.fn();
const sendPasswordChangedEmail = vi.fn();

vi.mock('#lib/server/auth-instance.js', () => ({ getAuth: () => ({ api: { changePassword } }) }));
vi.mock('#lib/server/step-up.js', () => {
	class StepUpError extends Error {}
	return { StepUpError, verifySessionPassword };
});
vi.mock('#lib/server/email.js', () => ({ sendPasswordChangedEmail }));
vi.mock('#lib/server/security/events.js', () => ({
	securityDb: () => ({}),
	recordSecurityEvent,
	requestContext: () => ({ ip: '203.0.113.7', country: 'FR', userAgent: 'test', path: '/app/profile' })
}));

const { changeAccountPassword, checkPasswordForm } = await import('./account-password');
const { StepUpError } = await import('#lib/server/step-up.js');

const USER = { id: 'u-1', email: 'owner@exemple.test', twoFactorEnabled: true, locale: 'fr' };
const SESSION_COOKIE = '__Secure-better-auth.session_token=new-token.signature; Max-Age=604800; Path=/; HttpOnly; Secure; SameSite=Lax';

function makeEvent(fields: Record<string, string>, user: unknown = USER) {
	const body = new FormData();
	for (const [name, value] of Object.entries(fields)) body.set(name, value);
	const set = vi.fn();
	const event = {
		locals: { user },
		request: new Request('https://site.exemple.test/app/profile?/password', { method: 'POST', body }),
		url: new URL('https://site.exemple.test/app/profile?/password'),
		cookies: { set }
	} as unknown as RequestEvent;
	return { event, set };
}

const VALID = { currentPassword: 'ancien-mot-de-passe', newPassword: 'Nouveau-mot-2026', confirmPassword: 'Nouveau-mot-2026' };

beforeEach(() => {
	vi.clearAllMocks();
	verifySessionPassword.mockResolvedValue(undefined);
	changePassword.mockResolvedValue({ headers: new Headers({ 'set-cookie': SESSION_COOKIE }), response: {} });
	sendPasswordChangedEmail.mockResolvedValue(undefined);
	recordSecurityEvent.mockResolvedValue(undefined);
});

describe('checkPasswordForm', () => {
	it('refuse un formulaire incomplet ou incohérent avant toute vérification', () => {
		const rules = m.auth_err_password_rules({ min: 8 });
		expect(checkPasswordForm('', 'Nouveau-mot1', 'Nouveau-mot1')).toBe(m.sa_err_password());
		expect(checkPasswordForm('ancien', 'Court-1', 'Court-1')).toBe(rules);
		expect(checkPasswordForm('ancien', 'nouveau-mot1', 'nouveau-mot1')).toBe(rules);
		expect(checkPasswordForm('ancien', 'NOUVEAU-MOT1', 'NOUVEAU-MOT1')).toBe(rules);
		expect(checkPasswordForm('ancien', 'Nouveau-mot', 'Nouveau-mot')).toBe(rules);
		expect(checkPasswordForm('ancien', 'Nouveaumot1', 'Nouveaumot1')).toBe(rules);
		expect(checkPasswordForm('ancien', `Aa1!${'x'.repeat(125)}`, `Aa1!${'x'.repeat(125)}`)).toBe(m.auth_err_password_length({ min: 8, max: 128 }));
		expect(checkPasswordForm('ancien', 'Nouveau-mot1', 'Autre-mot1!')).toBe(m.auth_passwords_mismatch());
		expect(checkPasswordForm('Meme-mot-2026', 'Meme-mot-2026', 'Meme-mot-2026')).toBe(m.profile_password_err_same());
		expect(checkPasswordForm('ancien', 'Nouveau-mot1', 'Nouveau-mot1')).toBeNull();
	});
});

describe('changeAccountPassword', () => {
	it('change le mot de passe, ferme les autres sessions, garde cet appareil connecté et prévient par e-mail', async () => {
		const { event, set } = makeEvent(VALID);
		await expect(changeAccountPassword(event)).resolves.toEqual({ passwordChanged: true });

		expect(verifySessionPassword).toHaveBeenCalledWith(
			'https://site.exemple.test',
			event.request.headers,
			'ancien-mot-de-passe',
			expect.objectContaining({ userId: 'u-1', email: 'owner@exemple.test', twoFactor: true })
		);
		expect(changePassword).toHaveBeenCalledWith({
			body: { currentPassword: 'ancien-mot-de-passe', newPassword: 'Nouveau-mot-2026', revokeOtherSessions: true },
			headers: event.request.headers,
			returnHeaders: true
		});
		expect(set).toHaveBeenCalledWith(
			'__Secure-better-auth.session_token',
			'new-token.signature',
			expect.objectContaining({ path: '/', httpOnly: true, secure: true, maxAge: 604800 })
		);
		expect(recordSecurityEvent).toHaveBeenCalledWith({}, expect.objectContaining({ kind: 'password_changed', userId: 'u-1' }));
		expect(sendPasswordChangedEmail).toHaveBeenCalledWith(expect.objectContaining({ to: 'owner@exemple.test', locale: 'fr', fromProfile: true }));
	});

	it('refuse un mauvais mot de passe actuel sans rien changer', async () => {
		verifySessionPassword.mockRejectedValue(new StepUpError(m.sa_err_password()));
		const { event, set } = makeEvent(VALID);
		const outcome = await changeAccountPassword(event);
		expect(outcome).toMatchObject({ status: 400, data: { passwordError: m.sa_err_password() } });
		expect(changePassword).not.toHaveBeenCalled();
		expect(set).not.toHaveBeenCalled();
		expect(sendPasswordChangedEmail).not.toHaveBeenCalled();
	});

	it('transmet le blocage du compte après trop d’essais', async () => {
		verifySessionPassword.mockRejectedValue(new StepUpError(m.auth_err_login_locked({ minutes: 15 })));
		const outcome = await changeAccountPassword(makeEvent(VALID).event);
		expect(outcome).toMatchObject({ status: 400, data: { passwordError: m.auth_err_login_locked({ minutes: 15 }) } });
	});

	it('ne vérifie rien quand le formulaire est invalide', async () => {
		const outcome = await changeAccountPassword(makeEvent({ ...VALID, confirmPassword: 'autre-chose' }).event);
		expect(outcome).toMatchObject({ status: 400, data: { passwordError: m.auth_passwords_mismatch() } });
		expect(verifySessionPassword).not.toHaveBeenCalled();
	});

	it('rend une erreur claire quand Better Auth refuse le changement', async () => {
		changePassword.mockRejectedValue(new APIError('BAD_REQUEST', { message: 'Credential account not found' }));
		const outcome = await changeAccountPassword(makeEvent(VALID).event);
		expect(outcome).toMatchObject({ status: 400, data: { passwordError: m.profile_password_err_failed() } });
		expect(recordSecurityEvent).not.toHaveBeenCalled();
	});

	it('exige une session', async () => {
		await expect(changeAccountPassword(makeEvent(VALID, null).event)).rejects.toMatchObject({ status: 401 });
	});
});
