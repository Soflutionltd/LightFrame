import { afterEach, describe, expect, it, vi } from 'vitest';
import {
	hasCloudflareEmailBinding,
	isEmailConfigured,
	sendCommentEmail,
	sendInquiryEmail,
	sendInvitationEmail,
	sendNewOrderEmail,
	sendPasswordResetEmail,
	sendSecurityAlertEmail,
	sendSuperAdminCodeEmail,
	sendSuperAdminDesignationEmail
} from './email.js';
import { formatReplyToHeader, normalizeReplyTo } from './smtp.js';

const env = { RESEND_API_KEY: 'test-key', RESEND_FROM: 'LightFrame <noreply@example.com>' };

function captureSend(): () => { subject: string; html: string; text: string; reply_to?: string } {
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
			roleLabel: 'Redakteur',
			link: 'https://example.com/invitation/abc',
			days: 7,
			locale: 'de',
			env
		});
		const message = sent();
		expect(message.subject).toBe('Einladung zu Galerie');
		expect(message.html).toContain('<html lang="de">');
		expect(message.text).toContain('Sie sind eingeladen, Galerie als Redakteur beizutreten.');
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

describe('transfert du super administrateur', () => {
	it('envoie le code en grand, sans lien', async () => {
		const sent = captureSend();
		await sendSuperAdminCodeEmail({
			to: 'owner@example.com',
			siteName: 'Galerie',
			origin: 'https://example.com',
			code: '482913',
			minutes: 10,
			successorEmail: 'next@example.com',
			locale: 'fr',
			env
		});
		const message = sent();
		expect(message.subject).toBe('Code de confirmation : 482913');
		expect(message.html).toContain('482913');
		expect(message.html).not.toContain('<a href');
		expect(message.text).toContain('next@example.com');
	});

	it('présente le rôle, les étapes et le lien au remplaçant', async () => {
		const sent = captureSend();
		await sendSuperAdminDesignationEmail({
			to: 'next@example.com',
			siteName: 'Galerie',
			origin: 'https://example.com',
			link: 'https://example.com/super-admin/abc',
			expiresAt: '2026-12-10T10:00:00Z',
			roleLabel: 'Propriétaire',
			roleDescription: 'Tout.',
			locale: 'fr',
			env
		});
		const message = sent();
		expect(message.subject).toBe('Galerie : le rôle de propriétaire vous est confié');
		expect(message.html).toContain('href="https://example.com/super-admin/abc"');
		expect(message.html).toContain('Propriétaire');
		expect(message.html).toContain('10 décembre 2026');
		expect(message.html).not.toContain('vous invite');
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
		expect(message.reply_to).toBe('Marie <marie@example.com>');
		expect(message.html).toContain('<html lang="it">');
		expect(message.text).toContain('(nessun messaggio)');
		expect(message.text).not.toContain('Telefono');
	});

	it('pose Reply-To vers le client sur une notification de commande', async () => {
		const sent = captureSend();
		await sendNewOrderEmail({
			to: 'marchand@example.com',
			locale: 'fr',
			siteName: 'Boutique',
			number: 42,
			customer: 'Camille Laurent',
			customerEmail: 'camille@example.com',
			lines: [{ title: 'Tirage A3', qty: 1, amount: '80,00 €' }],
			totals: { total: '80,00 €', shipping: '', vat: '13,33 €' },
			adminUrl: 'https://example.com/admin/shop/orders/42',
			env
		});
		expect(sent().reply_to).toBe('Camille Laurent <camille@example.com>');
	});

	it('ne duplique pas l’adresse dans Reply-To quand le client n’a pas de nom', async () => {
		const sent = captureSend();
		await sendNewOrderEmail({
			to: 'marchand@example.com',
			locale: 'fr',
			siteName: 'Boutique',
			number: 43,
			customer: 'client@example.com',
			customerEmail: 'client@example.com',
			lines: [{ title: 'Tirage A3', qty: 1, amount: '80,00 €' }],
			totals: { total: '80,00 €', shipping: '', vat: '13,33 €' },
			adminUrl: 'https://example.com/admin/shop/orders/43',
			env
		});
		expect(sent().reply_to).toBe('client@example.com');
	});

	it('pose Reply-To vers l’auteur d’un commentaire', async () => {
		const sent = captureSend();
		await sendCommentEmail({
			to: 'owner@example.com',
			locale: 'fr',
			siteName: 'Blog',
			postTitle: 'Article',
			authorName: 'Lucie Martin',
			authorEmail: 'lucie@example.com',
			content: 'Super article !',
			moderationUrl: 'https://example.com/admin/comments',
			env
		});
		expect(sent().reply_to).toBe('Lucie Martin <lucie@example.com>');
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

describe('Cloudflare Email Service binding', () => {
	it('détecte le binding env.EMAIL et envoie via EMAIL.send() sans RESEND_API_KEY', async () => {
		const send = vi.fn(async () => ({ messageId: 'cf-msg-1' }));
		const cfEnv = {
			EMAIL: { send },
			CLOUDFLARE_EMAIL_FROM: 'LightFrame <noreply@mon-domaine.fr>'
		};
		expect(hasCloudflareEmailBinding(cfEnv)).toBe(true);
		expect(await isEmailConfigured(cfEnv)).toBe(true);

		await sendPasswordResetEmail({
			to: 'owner@example.com',
			link: 'https://example.com/reset',
			minutes: 30,
			locale: 'fr',
			env: cfEnv
		});

		expect(send).toHaveBeenCalledTimes(1);
		const payload = (send.mock.calls[0] as unknown as [Record<string, unknown>])[0];
		expect(payload.from).toBe('LightFrame <noreply@mon-domaine.fr>');
		expect(payload.to).toBe('owner@example.com');
		expect(String(payload.subject)).toContain('Réinitialiser');
	});

	it('transmet un Reply-To structuré { email, name } sur env.EMAIL.send()', async () => {
		const send = vi.fn(async () => ({ messageId: 'cf-msg-2' }));
		const cfEnv = {
			EMAIL: { send },
			CLOUDFLARE_EMAIL_FROM: 'LightFrame <noreply@mon-domaine.fr>'
		};
		await sendInquiryEmail({
			to: 'contact@mon-domaine.fr',
			siteName: 'Studio',
			subjectLabel: 'Devis',
			name: 'Alex Martin',
			email: 'alex@prospect.fr',
			phone: '',
			message: 'Bonjour',
			sourceUrl: 'https://mon-domaine.fr/contact',
			locale: 'fr',
			env: cfEnv
		});
		const payload = (send.mock.calls[0] as unknown as [Record<string, unknown>])[0];
		expect(payload.replyTo).toEqual({ email: 'alex@prospect.fr', name: 'Alex Martin' });
	});
});

describe('normalisation Reply-To', () => {
	it('assainit les caractères dangereux et protège contre l’injection d’en-têtes', () => {
		expect(normalizeReplyTo({ email: 'prospect@example.com\r\nBcc: evil@example.com', name: 'Test' })).toBeUndefined();
		expect(normalizeReplyTo({ email: 'not-an-email', name: 'Test' })).toBeUndefined();
		expect(formatReplyToHeader({ email: 'marie@example.com', name: 'Dupont, "Marie"\r\n<x>' })).toBe('"Dupont, Marie x" <marie@example.com>');
		expect(formatReplyToHeader('simple@example.com')).toBe('simple@example.com');
	});
});
