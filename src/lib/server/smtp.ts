/**
 * LIGHTFRAME — Envoi des e-mails par un serveur SMTP au choix de l'instance.
 *
 * Réglé dans l'administration (Réglages > E-mails), gardé dans instance_settings : clé `smtp`
 * (hôte, port, sécurité, identifiant, expéditeur) et `smtp_password`, chiffré avec le secret de
 * l'instance. Le mot de passe ne repart jamais vers le navigateur.
 *
 * Les Workers ouvrent une connexion TCP sortante (`cloudflare:sockets`) ; le port 25 y est bloqué :
 * 465 (TLS direct) ou 587 (STARTTLS).
 */
import { decryptSecret, encryptSecret } from '#lib/server/backup/secret.js';
import type { D1Like } from '#lib/db/d1-adapter.js';

const SETTINGS_KEY = 'smtp';
const PASSWORD_KEY = 'smtp_password';
const PURPOSE = 'smtp-password';
const HOST = /^(?=.{1,253}$)(?!-)[a-z0-9-]{1,63}(?<!-)(\.(?!-)[a-z0-9-]{1,63}(?<!-))+$/i;
const EMAIL = /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]{2,}$/;

export interface SmtpSettings {
	host: string;
	port: number;
	/** `tls` : chiffré dès la connexion (465) ; `starttls` : chiffrement négocié (587). */
	security: 'tls' | 'starttls';
	username: string;
	fromEmail: string;
	fromName: string;
}

export interface SmtpView extends SmtpSettings {
	hasPassword: boolean;
}

export type SmtpError = 'host' | 'port' | 'port25' | 'security' | 'username' | 'from' | 'password';

export async function readSmtp(db: D1Like): Promise<SmtpView | null> {
	const { results } = await db
		.prepare('SELECT key, value FROM instance_settings WHERE key IN (?1, ?2)')
		.bind(SETTINGS_KEY, PASSWORD_KEY)
		.all<{ key: string; value: string }>();
	const rows = new Map((results ?? []).map((row) => [row.key, row.value]));
	const raw = rows.get(SETTINGS_KEY);
	if (!raw) return null;
	return { ...(JSON.parse(raw) as SmtpSettings), hasPassword: rows.has(PASSWORD_KEY) };
}

/** Champs du formulaire validés, ou la première erreur. Mot de passe vide : celui en place est gardé. */
export function parseSmtp(form: Record<string, unknown>): { settings: SmtpSettings; password: string } | { error: SmtpError } {
	const text = (key: string) => (typeof form[key] === 'string' ? (form[key] as string).trim() : '');
	const host = text('host').toLowerCase();
	if (!HOST.test(host)) return { error: 'host' };
	const port = Number(text('port'));
	if (!Number.isInteger(port) || port < 1 || port > 65535) return { error: 'port' };
	if (port === 25) return { error: 'port25' };
	const security = text('security');
	if (security !== 'tls' && security !== 'starttls') return { error: 'security' };
	const username = text('username');
	if (!username || username.length > 200) return { error: 'username' };
	const fromEmail = text('fromEmail').toLowerCase();
	if (!EMAIL.test(fromEmail)) return { error: 'from' };
	const fromName = text('fromName').replace(/[\r\n"<>]/g, '').slice(0, 80);
	const password = typeof form.password === 'string' ? form.password : '';
	if (password.length > 500) return { error: 'password' };
	return { settings: { host, port, security, username, fromEmail, fromName }, password };
}

export async function saveSmtp(db: D1Like, settings: SmtpSettings, password: string, instanceSecret: string): Promise<void> {
	const now = new Date().toISOString();
	const upsert = `INSERT INTO instance_settings (key, value, updated_at) VALUES (?1, ?2, ?3)
		ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`;
	await db.prepare(upsert).bind(SETTINGS_KEY, JSON.stringify(settings), now).run();
	if (password) await db.prepare(upsert).bind(PASSWORD_KEY, await encryptSecret(password, instanceSecret, PURPOSE), now).run();
}

export async function removeSmtp(db: D1Like): Promise<void> {
	await db.prepare('DELETE FROM instance_settings WHERE key IN (?1, ?2)').bind(SETTINGS_KEY, PASSWORD_KEY).run();
}

export interface ReplyToAddress {
	email: string;
	name?: string;
}

export type MailReplyTo = string | ReplyToAddress;

export interface OutgoingMail {
	to: string;
	subject: string;
	html: string;
	text: string;
	replyTo?: MailReplyTo;
}

/** Valide et nettoie une adresse Reply-To (anti-injection d'en-têtes CRLF). */
export function normalizeReplyTo(replyTo?: MailReplyTo): ReplyToAddress | undefined {
	if (!replyTo) return undefined;
	const rawEmail = typeof replyTo === 'string' ? replyTo : replyTo.email;
	const email = rawEmail.trim();
	if (!email || /[\r\n]/.test(email) || !EMAIL.test(email)) return undefined;
	if (typeof replyTo === 'string' || !replyTo.name) return { email };
	const name = replyTo.name
		.replace(/[\x00-\x1f\x7f"<>\\]/g, ' ')
		.replace(/\s+/g, ' ')
		.trim()
		.slice(0, 80);
	if (!name || name.toLowerCase() === email.toLowerCase()) return { email };
	return { email, name };
}

/** Formate une adresse Reply-To au format RFC 5322 (`Nom <email>` ou `email`). */
export function formatReplyToHeader(replyTo?: MailReplyTo): string | undefined {
	const normalized = normalizeReplyTo(replyTo);
	if (!normalized) return undefined;
	if (!normalized.name) return normalized.email;
	const needsQuotes = /[(),.:;@[\]]/.test(normalized.name);
	const display = needsQuotes ? `"${normalized.name}"` : normalized.name;
	return `${display} <${normalized.email}>`;
}

/** Envoie par le serveur SMTP réglé ; lève une erreur explicite si l'envoi échoue. */
export async function sendViaSmtp(db: D1Like, instanceSecret: string, mail: OutgoingMail): Promise<void> {
	const smtp = await readSmtp(db);
	if (!smtp) throw new Error('SMTP non réglé sur cette instance.');
	const stored = await db.prepare('SELECT value FROM instance_settings WHERE key = ?1').bind(PASSWORD_KEY).first<{ value: string }>();
	if (!stored) throw new Error('SMTP : mot de passe absent.');
	const password = await decryptSecret(stored.value, instanceSecret, PURPOSE);
	const reply = normalizeReplyTo(mail.replyTo);
	// Chargé à l'envoi : `cloudflare:sockets` n'existe que dans le Worker.
	const { WorkerMailer } = await import('worker-mailer');
	await WorkerMailer.send(
		{
			host: smtp.host,
			port: smtp.port,
			secure: smtp.security === 'tls',
			startTls: smtp.security === 'starttls',
			credentials: { username: smtp.username, password },
			authType: ['plain', 'login'],
			socketTimeoutMs: 15_000,
			responseTimeoutMs: 15_000
		},
		{
			from: smtp.fromName ? { name: smtp.fromName, email: smtp.fromEmail } : smtp.fromEmail,
			to: mail.to,
			...(reply ? { reply } : {}),
			subject: mail.subject,
			text: mail.text,
			html: mail.html
		}
	);
}
