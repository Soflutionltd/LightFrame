/**
 * LIGHTFRAME — Rotation atomique du jeton TOTP (changement de téléphone / d'application).
 *
 * Le jeton actif n'est jamais coupé pendant le changement : un nouveau secret chiffré est préparé
 * dans la table `verification` (15 min) et ne remplace l'ancien dans `twoFactor` qu'après la
 * validation d'un vrai code à 6 chiffres généré par la nouvelle application.
 */
import { generateRandomString, symmetricDecrypt, symmetricEncrypt } from 'better-auth/crypto';
import type { D1Like } from '#lib/db/d1-adapter.js';

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const ROTATION_TTL_MS = 15 * 60 * 1000;
const TOTP_PERIOD_SECONDS = 30;
const TOTP_DIGITS = 6;
const ISSUER = 'LightFrame';

/** Encode un tampon d'octets en Base32 RFC 4648 sans bourrage (format attendu par les applis TOTP). */
export function encodeBase32(bytes: Uint8Array): string {
	let bits = 0;
	let value = 0;
	let output = '';
	for (const byte of bytes) {
		value = (value << 8) | byte;
		bits += 8;
		while (bits >= 5) {
			output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
			bits -= 5;
		}
	}
	if (bits > 0) {
		output += BASE32_ALPHABET[(value << (5 - bits)) & 31];
	}
	return output;
}

/** Construit l'URI `otpauth://` standard (1Password, Google Authenticator, Apple Mots de passe, Authy). */
export function buildTotpUri(secret: string, email: string, issuer = ISSUER): { totpURI: string; manualSecret: string } {
	const manualSecret = encodeBase32(new TextEncoder().encode(secret));
	const label = `${encodeURIComponent(issuer)}:${encodeURIComponent(email)}`;
	const params = new URLSearchParams({
		secret: manualSecret,
		issuer,
		digits: String(TOTP_DIGITS),
		period: String(TOTP_PERIOD_SECONDS)
	});
	return {
		totpURI: `otpauth://totp/${label}?${params.toString()}`,
		manualSecret
	};
}

/** Extrait la clé Base32 manuelle depuis une URI `otpauth://totp/...`. */
export function extractManualSecret(totpURI: string): string {
	try {
		const url = new URL(totpURI);
		return url.searchParams.get('secret') ?? '';
	} catch {
		return '';
	}
}

/** Génère un code TOTP à 6 chiffres RFC 6238 (HMAC-SHA1) pour un instant donné. */
export async function generateTotpCode(secret: string, timestampMs = Date.now()): Promise<string> {
	const counter = Math.floor(timestampMs / 1000 / TOTP_PERIOD_SECONDS);
	const counterBytes = new Uint8Array(8);
	let remaining = counter;
	for (let index = 7; index >= 0; index -= 1) {
		counterBytes[index] = remaining & 0xff;
		remaining = Math.floor(remaining / 256);
	}
	const key = await crypto.subtle.importKey(
		'raw',
		new TextEncoder().encode(secret),
		{ name: 'HMAC', hash: 'SHA-1' },
		false,
		['sign']
	);
	const signature = new Uint8Array(await crypto.subtle.sign('HMAC', key, counterBytes));
	const offset = signature[signature.length - 1] & 0x0f;
	const binary =
		((signature[offset] & 0x7f) << 24) |
		((signature[offset + 1] & 0xff) << 16) |
		((signature[offset + 2] & 0xff) << 8) |
		(signature[offset + 3] & 0xff);
	return String(binary % 10 ** TOTP_DIGITS).padStart(TOTP_DIGITS, '0');
}

/** Vérifie un code TOTP à 6 chiffres avec une tolérance d'un créneau (±30 s) pour le décalage d'horloge. */
export async function verifyTotpCode(secret: string, rawCode: string, timestampMs = Date.now()): Promise<boolean> {
	const normalized = rawCode.replace(/\s+/g, '');
	if (!/^\d{6}$/.test(normalized)) return false;
	for (const stepOffset of [-1, 0, 1]) {
		const candidate = await generateTotpCode(secret, timestampMs + stepOffset * TOTP_PERIOD_SECONDS * 1000);
		if (candidate === normalized) return true;
	}
	return false;
}

function rotationIdentifier(userId: string): string {
	return `totp-rotate:${userId}`;
}

/** Prépare un nouveau secret TOTP en attente sans toucher au jeton actuellement actif. */
export async function startTotpRotation(
	authDb: D1Like,
	secretKey: string,
	userId: string,
	email: string,
	now = new Date()
): Promise<{ totpURI: string; manualSecret: string }> {
	const secret = generateRandomString(32);
	const encrypted = await symmetricEncrypt({ key: secretKey, data: secret });
	const identifier = rotationIdentifier(userId);
	const expiresAt = new Date(now.getTime() + ROTATION_TTL_MS).toISOString();

	await authDb.prepare('DELETE FROM verification WHERE identifier = ?').bind(identifier).run();
	await authDb
		.prepare('INSERT INTO verification (id, identifier, value, expiresAt, createdAt, updatedAt) VALUES (?, ?, ?, ?, ?, ?)')
		.bind(crypto.randomUUID(), identifier, encrypted, expiresAt, now.toISOString(), now.toISOString())
		.run();

	return buildTotpUri(secret, email);
}

/** Confirme la rotation avec un code du nouveau jeton et remplace le secret actif de manière atomique. */
export async function confirmTotpRotation(
	authDb: D1Like,
	secretKey: string,
	userId: string,
	rawCode: string,
	now = new Date()
): Promise<'ok' | 'expired' | 'invalid_code'> {
	const identifier = rotationIdentifier(userId);
	const pending = await authDb
		.prepare('SELECT id, value, expiresAt FROM verification WHERE identifier = ? ORDER BY createdAt DESC LIMIT 1')
		.bind(identifier)
		.first<{ id: string; value: string; expiresAt: string }>();

	if (!pending || Date.parse(pending.expiresAt) <= now.getTime()) {
		await authDb.prepare('DELETE FROM verification WHERE identifier = ?').bind(identifier).run();
		return 'expired';
	}

	const secret = await symmetricDecrypt({ key: secretKey, data: pending.value });
	const valid = await verifyTotpCode(secret, rawCode, now.getTime());
	if (!valid) return 'invalid_code';

	const existing = await authDb
		.prepare('SELECT id FROM twoFactor WHERE userId = ? LIMIT 1')
		.bind(userId)
		.first<{ id: string }>();

	if (existing) {
		await authDb
			.prepare('UPDATE twoFactor SET secret = ?, verified = 1, failedVerificationCount = 0, lockedUntil = NULL WHERE id = ?')
			.bind(pending.value, existing.id)
			.run();
	} else {
		await authDb
			.prepare('INSERT INTO twoFactor (id, userId, secret, backupCodes, verified) VALUES (?, ?, ?, ?, 1)')
			.bind(crypto.randomUUID(), userId, pending.value, '[]')
			.run();
	}

	await authDb
		.prepare('UPDATE user SET twoFactorEnabled = 1, updatedAt = ? WHERE id = ?')
		.bind(now.toISOString(), userId)
		.run();
	await authDb.prepare('DELETE FROM verification WHERE identifier = ?').bind(identifier).run();
	return 'ok';
}
