import { afterEach, describe, expect, it, vi } from 'vitest';
import { sendInquiryEmail, sendInvitationEmail, sendPasswordResetEmail, sendSecurityAlertEmail } from './email.js';

const env = { RESEND_API_KEY: 'test-key', RESEND_FROM: 'LightFrame <noreply@example.com>' };

function captureSend(): () => { subject: string; html: string; text: string } {
	const fetchMock = vi.fn(async () => new Response('{}', { status: 200 }));
	vi.stubGlobal('fetch', fetchMock);
	return () => JSON.parse(String((fetchMock.mock.calls[0] as unknown as [string, RequestInit])[1].body));
}

afterEach(() => vi.unstubAllGlobals());

describe('e-mails de compte', () => {
	it('écrit dans la langue du compte destinataire', async () => {
		const sent = captureSend();
		await sendInvitationEmail({
			to: 'a@example.com',
			siteName: 'Galerie',
			inviterName: 'Antoine',
			roleLabel: 'Redakteur',
			link: 'https://example.com/invitation/abc',
			days: 7,
			locale: 'de',
			env
		});
		const message = sent();
		expect(message.subject).toBe('Einladung zu Galerie');
		expect(message.html).toContain('<html lang="de">');
		expect(message.text).toContain('Antoine lädt Sie ein, Galerie als Redakteur beizutreten.');
	});

	it('retombe sur la langue de la requête sans langue de compte valide', async () => {
		const sent = captureSend();
		await sendPasswordResetEmail({ to: 'a@example.com', link: 'https://example.com/r', minutes: 30, locale: 'xx', env });
		const message = sent();
		expect(message.subject).toBe('Réinitialiser votre mot de passe');
		expect(message.html).toContain('<html lang="fr">');
		expect(message.text).toContain('valable 30 minutes');
	});
});

describe('notifications du site', () => {
	it('écrit la demande dans la langue du propriétaire', async () => {
		const sent = captureSend();
		await sendInquiryEmail({
			to: 'galerie@example.com',
			siteName: 'Galerie',
			subjectLabel: 'Sans titre, 2024',
			name: 'Marie',
			email: 'marie@example.com',
			phone: '',
			message: '',
			sourceUrl: 'https://example.com/oeuvres/sans-titre',
			unverified: true,
			locale: 'it',
			env
		});
		const message = sent();
		expect(message.subject).toBe('[Non verificata] Nuova richiesta: Sans titre, 2024');
		expect(message.html).toContain('<html lang="it">');
		expect(message.text).toContain('(nessun messaggio)');
		expect(message.text).not.toContain('Telefono');
	});

	it('écrit l’alerte de sécurité dans la langue du propriétaire', async () => {
		const sent = captureSend();
		await sendSecurityAlertEmail({
			to: 'owner@example.com',
			locale: 'es',
			siteName: 'Galerie',
			findings: [{ key: 'uploads', level: 'warning', code: 'uploads_refused', params: { count: 6 } }],
			env
		});
		const message = sent();
		expect(message.subject).toBe('Seguridad: 1 punto por revisar en Galerie');
		expect(message.html).toContain('<html lang="es">');
		expect(message.text).toContain('6 subidas rechazadas desde el último control');
	});
});
