/**
 * LIGHTFRAME — Gestion multi-applications TOTP nommées (1Password, Google Authenticator, etc.).
 *
 * Chaque application enregistrée possède son propre secret chiffré dans `totp_authenticators`
 * ainsi qu'un nom libre et sa dernière date d'utilisation. La table `twoFactor` de Better Auth
 * reste synchronisée (codes de secours, verrouillage, secret actif) pour préserver l'ensemble du
 * flux Better Auth (login, trustDevice, OAuth MCP, step-up).
 */
import { generateRandomString, symmetricDecrypt, symmetricEncrypt } from 'better-auth/crypto';
import type { D1Like } from '#lib/db/d1-adapter.js';
import { buildTotpUri, verifyTotpCode } from '#lib/server/totp-rotation.js';
import { invalidateVerifiedTotpCache } from '#lib/server/two-factor-guard.js';

export const MAX_TOTP_AUTHENTICATORS = 10;
export const MAX_AUTHENTICATOR_NAME_LENGTH = 60;

const ADD_TTL_MS = 15 * 60 * 1000;
const BASE32_PREFIX = 'base32:';
const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export interface TotpAuthenticatorSummary {
	id: string;
	name: string;
	createdAt: string;
	lastUsedAt: string | null;
}

interface TotpAuthenticatorRow {
	id: string;
	user_id: string;
	name: string;
	secret: string;
	created_at: string;
	last_used_at: string | null;
}

interface PendingAuthenticatorPayload {
	name: string;
	secret: string;
}

/** Nettoie et valide le nom d'une application d'authentification (1 à 60 caractères). */
export function normalizeAuthenticatorName(raw: unknown): string {
	if (typeof raw !== 'string') return '';
	const cleaned = raw.replace(/[\r\n\t\x00-\x1f\x7f]+/g, ' ').replace(/\s+/g, ' ').trim();
	return cleaned.slice(0, MAX_AUTHENTICATOR_NAME_LENGTH);
}

function decodeBase32(input: string): Uint8Array {
	const cleaned = input.toUpperCase().replace(/=+$/, '').replace(/\s+/g, '');
	const bytes: number[] = [];
	let bits = 0;
	let value = 0;
	for (const char of cleaned) {
		const index = BASE32_ALPHABET.indexOf(char);
		if (index === -1) continue;
		value = (value << 5) | index;
		bits += 5;
		if (bits >= 8) {
			bytes.push((value >>> (bits - 8)) & 0xff);
			bits -= 8;
		}
	}
	return new Uint8Array(bytes);
}

async function verifyEncryptedTotpSecret(
	secretKey: string,
	encryptedSecret: string,
	rawCode: string,
	timestampMs: number
): Promise<boolean> {
	const plain = await symmetricDecrypt({ key: secretKey, data: encryptedSecret });
	if (!plain.startsWith(BASE32_PREFIX)) {
		return verifyTotpCode(plain, rawCode, timestampMs);
	}
	// Compatibilité avec les secrets importés au format `base32:` de Better Auth.
	const keyBytes = decodeBase32(plain.slice(BASE32_PREFIX.length));
	const normalized = rawCode.replace(/\s+/g, '');
	if (!/^\d{6}$/.test(normalized)) return false;
	const hmacKey = await crypto.subtle.importKey('raw', keyBytes as BufferSource, { name: 'HMAC', hash: 'SHA-1' }, false, ['sign']);
	for (const stepOffset of [-1, 0, 1]) {
		const counter = Math.floor((timestampMs + stepOffset * 30_000) / 1000 / 30);
		const counterBytes = new Uint8Array(8);
		let remaining = counter;
		for (let index = 7; index >= 0; index -= 1) {
			counterBytes[index] = remaining & 0xff;
			remaining = Math.floor(remaining / 256);
		}
		const signature = new Uint8Array(await crypto.subtle.sign('HMAC', hmacKey, counterBytes));
		const offset = signature[signature.length - 1] & 0x0f;
		const binary =
			((signature[offset] & 0x7f) << 24) |
			((signature[offset + 1] & 0xff) << 16) |
			((signature[offset + 2] & 0xff) << 8) |
			(signature[offset + 3] & 0xff);
		const candidate = String(binary % 1_000_000).padStart(6, '0');
		if (candidate === normalized) return true;
	}
	return false;
}

function addIdentifier(userId: string): string {
	return `totp-add:${userId}`;
}

function toSummary(row: Pick<TotpAuthenticatorRow, 'id' | 'name' | 'created_at' | 'last_used_at'>): TotpAuthenticatorSummary {
	return {
		id: row.id,
		name: row.name,
		createdAt: row.created_at,
		lastUsedAt: row.last_used_at
	};
}

/**
 * Si le compte possède un secret vérifié dans `twoFactor` mais aucune ligne dans
 * `totp_authenticators` (compte créé via Better Auth avant renommage ou avant migration),
 * crée l'entrée correspondante de façon idempotente.
 */
export async function ensureAuthenticatorsSynced(
	authDb: D1Like,
	userId: string,
	now = new Date()
): Promise<TotpAuthenticatorRow[]> {
	const existing = await authDb
		.prepare('SELECT id, user_id, name, secret, created_at, last_used_at FROM totp_authenticators WHERE user_id = ? ORDER BY created_at ASC')
		.bind(userId)
		.all<TotpAuthenticatorRow>();
	const rows = existing.results ?? [];
	if (rows.length > 0) return rows;

	const legacy = await authDb
		.prepare('SELECT id, secret, verified FROM twoFactor WHERE userId = ? LIMIT 1')
		.bind(userId)
		.first<{ id: string; secret: string | null; verified: number | null }>();
	if (!legacy || typeof legacy.secret !== 'string' || legacy.secret.trim().length === 0 || legacy.verified === 0) {
		return [];
	}

	const createdAt = now.toISOString();
	const id = `legacy-${legacy.id}`;
	await authDb
		.prepare('INSERT OR IGNORE INTO totp_authenticators (id, user_id, name, secret, created_at, last_used_at) VALUES (?, ?, ?, ?, ?, NULL)')
		.bind(id, userId, '', legacy.secret, createdAt)
		.run();

	const refreshed = await authDb
		.prepare('SELECT id, user_id, name, secret, created_at, last_used_at FROM totp_authenticators WHERE user_id = ? ORDER BY created_at ASC')
		.bind(userId)
		.all<TotpAuthenticatorRow>();
	return refreshed.results ?? [];
}

/** Liste publique (sans secret) des applications d'authentification actives du compte. */
export async function listTotpAuthenticators(authDb: D1Like, userId: string): Promise<TotpAuthenticatorSummary[]> {
	const rows = await ensureAuthenticatorsSynced(authDb, userId);
	return rows.map(toSummary);
}

/**
 * Enregistre le nom choisi lors de la toute première activation 2FA (`/admin/2fa-setup`),
 * juste après `twoFactor.verifyTotp()`.
 */
export async function nameInitialAuthenticator(
	authDb: D1Like,
	userId: string,
	rawName: unknown,
	now = new Date()
): Promise<TotpAuthenticatorSummary | null> {
	const name = normalizeAuthenticatorName(rawName);
	if (!name) return null;
	const rows = await ensureAuthenticatorsSynced(authDb, userId, now);
	const first = rows[0];
	if (!first) return null;
	await authDb
		.prepare('UPDATE totp_authenticators SET name = ?, last_used_at = COALESCE(last_used_at, ?) WHERE id = ? AND user_id = ?')
		.bind(name, now.toISOString(), first.id, userId)
		.run();
	return {
		id: first.id,
		name,
		createdAt: first.created_at,
		lastUsedAt: first.last_used_at ?? now.toISOString()
	};
}

/** Prépare l'ajout d'une nouvelle application (secret stocké en attente 15 min). Le nom peut être fourni ici ou à la confirmation. */
export async function startAddAuthenticator(
	authDb: D1Like,
	secretKey: string,
	userId: string,
	email: string,
	rawName?: unknown,
	now = new Date()
): Promise<
	| { status: 'ok'; totpURI: string; manualSecret: string; name: string }
	| { status: 'limit_reached' }
> {
	const name = normalizeAuthenticatorName(rawName);

	const existing = await ensureAuthenticatorsSynced(authDb, userId, now);
	if (existing.length >= MAX_TOTP_AUTHENTICATORS) return { status: 'limit_reached' };

	const secret = generateRandomString(32);
	const encrypted = await symmetricEncrypt({ key: secretKey, data: secret });
	const identifier = addIdentifier(userId);
	const expiresAt = new Date(now.getTime() + ADD_TTL_MS).toISOString();
	const payload: PendingAuthenticatorPayload = { name, secret: encrypted };

	await authDb.prepare('DELETE FROM verification WHERE identifier = ?').bind(identifier).run();
	await authDb
		.prepare('INSERT INTO verification (id, identifier, value, expiresAt, createdAt, updatedAt) VALUES (?, ?, ?, ?, ?, ?)')
		.bind(crypto.randomUUID(), identifier, JSON.stringify(payload), expiresAt, now.toISOString(), now.toISOString())
		.run();

	const { totpURI, manualSecret } = buildTotpUri(secret, email);
	return { status: 'ok', totpURI, manualSecret, name };
}

/** Confirme l'ajout d'une nouvelle application avec son nom et un code à 6 chiffres, puis l'active. */
export async function confirmAddAuthenticator(
	authDb: D1Like,
	secretKey: string,
	userId: string,
	rawCode: string,
	rawName?: unknown,
	now = new Date()
): Promise<
	| { status: 'ok'; authenticator: TotpAuthenticatorSummary }
	| { status: 'expired' }
	| { status: 'invalid_name' }
	| { status: 'invalid_code' }
	| { status: 'limit_reached' }
> {
	const identifier = addIdentifier(userId);
	const pending = await authDb
		.prepare('SELECT id, value, expiresAt FROM verification WHERE identifier = ? ORDER BY createdAt DESC LIMIT 1')
		.bind(identifier)
		.first<{ id: string; value: string; expiresAt: string }>();

	if (!pending || Date.parse(pending.expiresAt) <= now.getTime()) {
		await authDb.prepare('DELETE FROM verification WHERE identifier = ?').bind(identifier).run();
		return { status: 'expired' };
	}

	let parsed: PendingAuthenticatorPayload;
	try {
		parsed = JSON.parse(pending.value) as PendingAuthenticatorPayload;
	} catch {
		await authDb.prepare('DELETE FROM verification WHERE identifier = ?').bind(identifier).run();
		return { status: 'expired' };
	}

	const finalName = normalizeAuthenticatorName(rawName) || normalizeAuthenticatorName(parsed.name);
	if (!finalName) return { status: 'invalid_name' };

	const valid = await verifyEncryptedTotpSecret(secretKey, parsed.secret, rawCode, now.getTime());
	if (!valid) return { status: 'invalid_code' };

	const existing = await ensureAuthenticatorsSynced(authDb, userId, now);
	if (existing.length >= MAX_TOTP_AUTHENTICATORS) {
		await authDb.prepare('DELETE FROM verification WHERE identifier = ?').bind(identifier).run();
		return { status: 'limit_reached' };
	}

	const nowIso = now.toISOString();
	const id = crypto.randomUUID();
	await authDb
		.prepare('INSERT INTO totp_authenticators (id, user_id, name, secret, created_at, last_used_at) VALUES (?, ?, ?, ?, ?, ?)')
		.bind(id, userId, finalName, parsed.secret, nowIso, nowIso)
		.run();

	// S'assure que la ligne `twoFactor` existe et est vérifiée pour Better Auth.
	const tfRow = await authDb
		.prepare('SELECT id FROM twoFactor WHERE userId = ? LIMIT 1')
		.bind(userId)
		.first<{ id: string }>();
	if (!tfRow) {
		await authDb
			.prepare('INSERT INTO twoFactor (id, userId, secret, backupCodes, verified) VALUES (?, ?, ?, ?, 1)')
			.bind(crypto.randomUUID(), userId, parsed.secret, '[]')
			.run();
	}

	await authDb
		.prepare('UPDATE user SET twoFactorEnabled = 1, updatedAt = ? WHERE id = ?')
		.bind(nowIso, userId)
		.run();
	await authDb.prepare('DELETE FROM verification WHERE identifier = ?').bind(identifier).run();
	invalidateVerifiedTotpCache(userId);

	return {
		status: 'ok',
		authenticator: { id, name: finalName, createdAt: nowIso, lastUsedAt: nowIso }
	};
}

/** Renomme une application d'authentification existante. */
export async function renameTotpAuthenticator(
	authDb: D1Like,
	userId: string,
	authenticatorId: string,
	rawName: unknown
): Promise<'ok' | 'invalid_name' | 'not_found'> {
	const name = normalizeAuthenticatorName(rawName);
	if (!name) return 'invalid_name';

	const rows = await ensureAuthenticatorsSynced(authDb, userId);
	if (!rows.some((row) => row.id === authenticatorId)) return 'not_found';

	await authDb
		.prepare('UPDATE totp_authenticators SET name = ? WHERE id = ? AND user_id = ?')
		.bind(name, authenticatorId, userId)
		.run();
	return 'ok';
}

/**
 * Supprime une application d'authentification nommée.
 * Refuse la suppression s'il ne reste qu'une seule application (2FA obligatoire).
 * Resynchronise `twoFactor.secret` avec une application restante si besoin.
 */
export async function removeTotpAuthenticator(
	authDb: D1Like,
	userId: string,
	authenticatorId: string
): Promise<'ok' | 'not_found' | 'last_authenticator'> {
	const rows = await ensureAuthenticatorsSynced(authDb, userId);
	const target = rows.find((row) => row.id === authenticatorId);
	if (!target) return 'not_found';
	if (rows.length <= 1) return 'last_authenticator';

	const remaining = rows.filter((row) => row.id !== authenticatorId);
	await authDb
		.prepare('DELETE FROM totp_authenticators WHERE id = ? AND user_id = ?')
		.bind(authenticatorId, userId)
		.run();

	// Ne laisse jamais `twoFactor.secret` pointer sur le secret supprimé.
	const nextPrimary = remaining[0];
	await authDb
		.prepare('UPDATE twoFactor SET secret = ?, verified = 1 WHERE userId = ?')
		.bind(nextPrimary.secret, userId)
		.run();
	invalidateVerifiedTotpCache(userId);

	return 'ok';
}

/**
 * Vérifie un code à 6 chiffres contre l'ensemble des applications actives du compte.
 * En cas de correspondance, enregistre `last_used_at` et synchronise `twoFactor.secret`
 * pour que la suite du flux Better Auth valide exactement ce facteur.
 */
export async function matchAndSyncTotpAuthenticator(
	authDb: D1Like,
	secretKey: string,
	userId: string,
	rawCode: string,
	now = new Date()
): Promise<{ id: string; name: string } | null> {
	const normalized = rawCode.replace(/\s+/g, '');
	if (!/^\d{6}$/.test(normalized)) return null;

	const rows = await ensureAuthenticatorsSynced(authDb, userId, now);
	if (rows.length === 0) return null;

	for (const row of rows) {
		try {
			const matched = await verifyEncryptedTotpSecret(secretKey, row.secret, normalized, now.getTime());
			if (!matched) continue;

			await authDb
				.prepare('UPDATE totp_authenticators SET last_used_at = ? WHERE id = ?')
				.bind(now.toISOString(), row.id)
				.run();

			const tfRow = await authDb
				.prepare('SELECT id, secret FROM twoFactor WHERE userId = ? LIMIT 1')
				.bind(userId)
				.first<{ id: string; secret: string | null }>();
			if (tfRow && tfRow.secret !== row.secret) {
				await authDb.prepare('UPDATE twoFactor SET secret = ? WHERE id = ?').bind(row.secret, tfRow.id).run();
			}
			return { id: row.id, name: row.name };
		} catch {
			// Secret illisible sur une entrée : on continue d'essayer les autres applications.
		}
	}

	return null;
}
