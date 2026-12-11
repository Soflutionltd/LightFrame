/**
 * LIGHTFRAME — Mobile companion app pairing codes & rotating device sessions (D1).
 *
 * Plaintext pairing codes, access tokens (`lfm_...`) and refresh tokens (`lfmr_...`)
 * are returned once and only their SHA-256 hashes are persisted in AUTH_DB.
 */

import type { D1Like } from '#lib/db/d1-adapter.js';

export const MOBILE_API_VERSION = 1;
export const MOBILE_ACCESS_PREFIX = 'lfm_';
export const MOBILE_REFRESH_PREFIX = 'lfmr_';
export const MOBILE_PAIR_TTL_MS = 5 * 60_000;
export const MOBILE_ACCESS_TTL_MS = 60 * 60_000;
export const MOBILE_REFRESH_TTL_MS = 90 * 24 * 60 * 60_000;
const LAST_USED_TOUCH_INTERVAL_MS = 5 * 60_000;
const MAX_DEVICE_NAME_LENGTH = 80;
const MAX_APP_VERSION_LENGTH = 32;
const MAX_PUSH_TOKEN_LENGTH = 512;

export type MobilePlatform = 'ios' | 'android' | 'other';

export interface MobilePushPrefs {
	forms: boolean;
	orders: boolean;
	aiApprovals: boolean;
	alerts: boolean;
}

export const DEFAULT_MOBILE_PUSH_PREFS: MobilePushPrefs = {
	forms: true,
	orders: true,
	aiApprovals: true,
	alerts: true
};

export interface MobileDeviceSummary {
	id: string;
	deviceName: string;
	platform: MobilePlatform;
	appVersion: string | null;
	pushEnabled: boolean;
	pushPrefs: MobilePushPrefs;
	lastUsedAt: string | null;
	createdAt: string;
}

export interface MobileAuthenticatedUser {
	id: string;
	email: string;
	name: string | null;
	username: string | null;
	displayUsername: string | null;
	twoFactorEnabled: boolean;
	locale: string | null;
}

export interface MobileAccessAuth {
	deviceId: string;
	deviceName: string;
	platform: MobilePlatform;
	pushEnabled: boolean;
	user: MobileAuthenticatedUser;
}

export interface MobilePairingCreated {
	id: string;
	code: string;
	pairingUri: string;
	expiresAt: string;
}

export interface MobileSessionTokens {
	device: MobileDeviceSummary;
	accessToken: string;
	accessExpiresAt: string;
	refreshToken: string;
	refreshExpiresAt: string;
}

export type MobileRefreshResult =
	| { status: 'ok'; tokens: MobileSessionTokens }
	| { status: 'invalid' }
	| { status: 'expired' }
	| { status: 'reuse_detected'; deviceId: string; userId: string };

const BASE32_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function randomBytes(length: number): Uint8Array {
	const bytes = new Uint8Array(length);
	crypto.getRandomValues(bytes);
	return bytes;
}

function bytesToHex(bytes: Uint8Array): string {
	return [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

export async function hashMobileToken(plain: string): Promise<string> {
	const encoded = new TextEncoder().encode(plain);
	const digest = await crypto.subtle.digest('SHA-256', encoded);
	return bytesToHex(new Uint8Array(digest));
}

/** Generates a 24-char Base32 pairing code (120 bits of entropy), formatted in 6 groups of 4. */
export function generatePairingCode(): string {
	const bytes = randomBytes(24);
	let raw = '';
	for (let index = 0; index < bytes.length; index++) {
		raw += BASE32_ALPHABET[bytes[index] % BASE32_ALPHABET.length];
	}
	return raw.match(/.{1,4}/g)?.join('-') ?? raw;
}

/** Normalizes a user-typed or scanned pairing code (strips hyphens/spaces, uppercases). */
export function normalizePairingCode(raw: unknown): string {
	if (typeof raw !== 'string') return '';
	const cleaned = raw.replace(/[\s-]+/g, '').toUpperCase();
	if (cleaned.length !== 24) return '';
	for (const char of cleaned) {
		if (!BASE32_ALPHABET.includes(char)) return '';
	}
	return cleaned;
}

function generateMobileSecret(prefix: string): string {
	return `${prefix}${bytesToHex(randomBytes(32))}`;
}

export function normalizeDeviceName(raw: unknown): string {
	if (typeof raw !== 'string') return 'LightFrame Mobile';
	const collapsed = raw.replace(/\s+/g, ' ').trim().slice(0, MAX_DEVICE_NAME_LENGTH);
	return collapsed || 'LightFrame Mobile';
}

export function normalizePlatform(raw: unknown): MobilePlatform {
	if (typeof raw !== 'string') return 'other';
	const normalized = raw.trim().toLowerCase();
	if (normalized === 'ios' || normalized === 'iphone' || normalized === 'ipad') return 'ios';
	if (normalized === 'android') return 'android';
	return 'other';
}

export function normalizeAppVersion(raw: unknown): string | null {
	if (typeof raw !== 'string') return null;
	const trimmed = raw.trim().slice(0, MAX_APP_VERSION_LENGTH);
	return trimmed || null;
}

export function parsePushPrefs(raw: unknown): MobilePushPrefs {
	let source: Record<string, unknown> | null = null;
	if (typeof raw === 'string') {
		try {
			const parsed: unknown = JSON.parse(raw);
			if (parsed && typeof parsed === 'object') source = parsed as Record<string, unknown>;
		} catch {
			source = null;
		}
	} else if (raw && typeof raw === 'object') {
		source = raw as Record<string, unknown>;
	}
	return {
		forms: typeof source?.forms === 'boolean' ? source.forms : DEFAULT_MOBILE_PUSH_PREFS.forms,
		orders: typeof source?.orders === 'boolean' ? source.orders : DEFAULT_MOBILE_PUSH_PREFS.orders,
		aiApprovals:
			typeof source?.aiApprovals === 'boolean' ? source.aiApprovals : DEFAULT_MOBILE_PUSH_PREFS.aiApprovals,
		alerts: typeof source?.alerts === 'boolean' ? source.alerts : DEFAULT_MOBILE_PUSH_PREFS.alerts
	};
}

export function extractMobileBearer(request: Request): string | null {
	const header = request.headers.get('authorization');
	if (!header) return null;
	const match = /^Bearer\s+(\S+)$/i.exec(header.trim());
	if (!match) return null;
	const token = match[1];
	return token.startsWith(MOBILE_ACCESS_PREFIX) ? token : null;
}

export function buildPairingUri(origin: string, code: string): string {
	const cleanOrigin = origin.replace(/\/+$/, '');
	const params = new URLSearchParams({ origin: cleanOrigin, code });
	return `lightframe://pair?${params.toString()}`;
}

interface SessionRow {
	id: string;
	user_id: string;
	device_name: string;
	platform: string;
	app_version: string | null;
	access_expires_at: string;
	refresh_token_hash: string;
	refresh_expires_at: string;
	push_token: string | null;
	push_prefs: string;
	last_used_at: string | null;
	revoked_at: string | null;
	created_at: string;
}

function rowToDeviceSummary(row: {
	id: string;
	device_name: string;
	platform: string;
	app_version: string | null;
	push_token: string | null;
	push_prefs: string;
	last_used_at: string | null;
	created_at: string;
}): MobileDeviceSummary {
	return {
		id: row.id,
		deviceName: row.device_name,
		platform: normalizePlatform(row.platform),
		appVersion: row.app_version ?? null,
		pushEnabled: Boolean(row.push_token && row.push_token.trim().length > 0),
		pushPrefs: parsePushPrefs(row.push_prefs),
		lastUsedAt: row.last_used_at ?? null,
		createdAt: row.created_at
	};
}

export async function createPairing(
	db: D1Like,
	userId: string,
	origin: string,
	now = new Date()
): Promise<MobilePairingCreated> {
	const nowIso = now.toISOString();
	const expiresAt = new Date(now.getTime() + MOBILE_PAIR_TTL_MS).toISOString();
	const id = crypto.randomUUID();
	const code = generatePairingCode();
	const canonical = normalizePairingCode(code);
	const codeHash = await hashMobileToken(canonical);

	// Clean up expired or already-used pairings for this account before creating a new one.
	await db
		.prepare('DELETE FROM mobile_pairings WHERE user_id = ? AND (expires_at <= ? OR used_at IS NOT NULL)')
		.bind(userId, nowIso)
		.run();

	await db
		.prepare(
			`INSERT INTO mobile_pairings (id, user_id, code_hash, expires_at, created_at)
			 VALUES (?, ?, ?, ?, ?)`
		)
		.bind(id, userId, codeHash, expiresAt, nowIso)
		.run();

	return {
		id,
		code,
		pairingUri: buildPairingUri(origin, code),
		expiresAt
	};
}

export async function exchangePairing(
	db: D1Like,
	input: {
		code: unknown;
		deviceName?: unknown;
		platform?: unknown;
		appVersion?: unknown;
	},
	now = new Date()
): Promise<MobileSessionTokens | null> {
	const canonical = normalizePairingCode(input.code);
	if (!canonical) return null;

	const nowIso = now.toISOString();
	const codeHash = await hashMobileToken(canonical);
	const pairing = await db
		.prepare(
			`SELECT id, user_id, expires_at, used_at
			 FROM mobile_pairings
			 WHERE code_hash = ?
			 LIMIT 1`
		)
		.bind(codeHash)
		.first<{ id: string; user_id: string; expires_at: string; used_at: string | null }>();

	if (!pairing || pairing.used_at !== null || pairing.expires_at <= nowIso) {
		return null;
	}

	// Atomically claim the pairing code so concurrent exchanges cannot mint two sessions.
	const claimed = await db
		.prepare('UPDATE mobile_pairings SET used_at = ? WHERE id = ? AND used_at IS NULL')
		.bind(nowIso, pairing.id)
		.run();
	const changes = (claimed as { meta?: { changes?: number }; changes?: number } | null)?.meta?.changes ??
		(claimed as { changes?: number } | null)?.changes;
	if (typeof changes === 'number' && changes === 0) {
		return null;
	}

	// Ensure the target account still exists.
	const userRow = await db
		.prepare('SELECT id FROM user WHERE id = ? LIMIT 1')
		.bind(pairing.user_id)
		.first<{ id: string }>();
	if (!userRow) return null;

	const deviceId = crypto.randomUUID();
	const deviceName = normalizeDeviceName(input.deviceName);
	const platform = normalizePlatform(input.platform);
	const appVersion = normalizeAppVersion(input.appVersion);

	const accessToken = generateMobileSecret(MOBILE_ACCESS_PREFIX);
	const refreshToken = generateMobileSecret(MOBILE_REFRESH_PREFIX);
	const [accessHash, refreshHash] = await Promise.all([
		hashMobileToken(accessToken),
		hashMobileToken(refreshToken)
	]);
	const accessExpiresAt = new Date(now.getTime() + MOBILE_ACCESS_TTL_MS).toISOString();
	const refreshExpiresAt = new Date(now.getTime() + MOBILE_REFRESH_TTL_MS).toISOString();

	await db
		.prepare(
			`INSERT INTO mobile_sessions (
				id, user_id, device_name, platform, app_version,
				access_token_hash, access_expires_at,
				refresh_token_hash, refresh_expires_at,
				push_prefs, last_used_at, created_at
			) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
		)
		.bind(
			deviceId,
			pairing.user_id,
			deviceName,
			platform,
			appVersion,
			accessHash,
			accessExpiresAt,
			refreshHash,
			refreshExpiresAt,
			JSON.stringify(DEFAULT_MOBILE_PUSH_PREFS),
			nowIso,
			nowIso
		)
		.run();

	return {
		device: {
			id: deviceId,
			deviceName,
			platform,
			appVersion,
			pushEnabled: false,
			pushPrefs: { ...DEFAULT_MOBILE_PUSH_PREFS },
			lastUsedAt: nowIso,
			createdAt: nowIso
		},
		accessToken,
		accessExpiresAt,
		refreshToken,
		refreshExpiresAt
	};
}

export async function authenticateMobileAccessToken(
	db: D1Like,
	plainAccessToken: string,
	now = new Date()
): Promise<MobileAccessAuth | null> {
	if (!plainAccessToken.startsWith(MOBILE_ACCESS_PREFIX)) return null;
	const tokenHash = await hashMobileToken(plainAccessToken);
	const nowIso = now.toISOString();

	const row = await db
		.prepare(
			`SELECT
				s.id AS device_id,
				s.device_name,
				s.platform,
				s.push_token,
				s.last_used_at,
				s.access_expires_at,
				s.revoked_at,
				u.id AS user_id,
				u.email,
				u.name,
				u.username,
				u.displayUsername,
				u.twoFactorEnabled,
				u.locale
			 FROM mobile_sessions s
			 JOIN user u ON u.id = s.user_id
			 WHERE s.access_token_hash = ?
			 LIMIT 1`
		)
		.bind(tokenHash)
		.first<{
			device_id: string;
			device_name: string;
			platform: string;
			push_token: string | null;
			last_used_at: string | null;
			access_expires_at: string;
			revoked_at: string | null;
			user_id: string;
			email: string;
			name: string | null;
			username: string | null;
			displayUsername: string | null;
			twoFactorEnabled: number | boolean | null;
			locale: string | null;
		}>();

	if (!row || row.revoked_at !== null || row.access_expires_at <= nowIso) {
		return null;
	}

	const lastUsedMs = row.last_used_at ? Date.parse(row.last_used_at) : Number.NaN;
	if (!Number.isFinite(lastUsedMs) || now.getTime() - lastUsedMs >= LAST_USED_TOUCH_INTERVAL_MS) {
		await db
			.prepare('UPDATE mobile_sessions SET last_used_at = ? WHERE id = ?')
			.bind(nowIso, row.device_id)
			.run()
			.catch(() => {});
	}

	return {
		deviceId: row.device_id,
		deviceName: row.device_name,
		platform: normalizePlatform(row.platform),
		pushEnabled: Boolean(row.push_token && row.push_token.trim().length > 0),
		user: {
			id: row.user_id,
			email: row.email,
			name: row.name ?? null,
			username: row.username ?? null,
			displayUsername: row.displayUsername ?? null,
			twoFactorEnabled: row.twoFactorEnabled === true || row.twoFactorEnabled === 1,
			locale: row.locale ?? null
		}
	};
}

export async function refreshMobileSession(
	db: D1Like,
	plainRefreshToken: string,
	now = new Date()
): Promise<MobileRefreshResult> {
	if (!plainRefreshToken.startsWith(MOBILE_REFRESH_PREFIX)) {
		return { status: 'invalid' };
	}

	const refreshHash = await hashMobileToken(plainRefreshToken);
	const nowIso = now.toISOString();

	const active = await db
		.prepare(
			`SELECT id, user_id, device_name, platform, app_version,
				access_expires_at, refresh_token_hash, refresh_expires_at,
				push_token, push_prefs, last_used_at, revoked_at, created_at
			 FROM mobile_sessions
			 WHERE refresh_token_hash = ?
			 LIMIT 1`
		)
		.bind(refreshHash)
		.first<SessionRow>();

	if (!active) {
		// Detect replay of an already-rotated refresh token and revoke the compromised session.
		const replayed = await db
			.prepare('SELECT id, user_id, revoked_at FROM mobile_sessions WHERE previous_refresh_hash = ? LIMIT 1')
			.bind(refreshHash)
			.first<{ id: string; user_id: string; revoked_at: string | null }>();
		if (replayed) {
			if (replayed.revoked_at === null) {
				await db
					.prepare('UPDATE mobile_sessions SET revoked_at = ? WHERE id = ?')
					.bind(nowIso, replayed.id)
					.run();
			}
			return { status: 'reuse_detected', deviceId: replayed.id, userId: replayed.user_id };
		}
		return { status: 'invalid' };
	}

	if (active.revoked_at !== null) {
		return { status: 'invalid' };
	}
	if (active.refresh_expires_at <= nowIso) {
		return { status: 'expired' };
	}

	const newAccessToken = generateMobileSecret(MOBILE_ACCESS_PREFIX);
	const newRefreshToken = generateMobileSecret(MOBILE_REFRESH_PREFIX);
	const [newAccessHash, newRefreshHash] = await Promise.all([
		hashMobileToken(newAccessToken),
		hashMobileToken(newRefreshToken)
	]);
	const accessExpiresAt = new Date(now.getTime() + MOBILE_ACCESS_TTL_MS).toISOString();
	const refreshExpiresAt = new Date(now.getTime() + MOBILE_REFRESH_TTL_MS).toISOString();

	const updated = await db
		.prepare(
			`UPDATE mobile_sessions
			 SET access_token_hash = ?,
			     access_expires_at = ?,
			     previous_refresh_hash = ?,
			     refresh_token_hash = ?,
			     refresh_expires_at = ?,
			     last_used_at = ?
			 WHERE id = ? AND refresh_token_hash = ? AND revoked_at IS NULL`
		)
		.bind(
			newAccessHash,
			accessExpiresAt,
			active.refresh_token_hash,
			newRefreshHash,
			refreshExpiresAt,
			nowIso,
			active.id,
			active.refresh_token_hash
		)
		.run();

	const changes = (updated as { meta?: { changes?: number }; changes?: number } | null)?.meta?.changes ??
		(updated as { changes?: number } | null)?.changes;
	if (typeof changes === 'number' && changes === 0) {
		return { status: 'invalid' };
	}

	return {
		status: 'ok',
		tokens: {
			device: rowToDeviceSummary({ ...active, last_used_at: nowIso }),
			accessToken: newAccessToken,
			accessExpiresAt,
			refreshToken: newRefreshToken,
			refreshExpiresAt
		}
	};
}

export async function listMobileDevices(db: D1Like, userId: string): Promise<MobileDeviceSummary[]> {
	try {
		const { results } = await db
			.prepare(
				`SELECT id, device_name, platform, app_version, push_token, push_prefs, last_used_at, created_at
				 FROM mobile_sessions
				 WHERE user_id = ? AND revoked_at IS NULL
				 ORDER BY COALESCE(last_used_at, created_at) DESC`
			)
			.bind(userId)
			.all<{
				id: string;
				device_name: string;
				platform: string;
				app_version: string | null;
				push_token: string | null;
				push_prefs: string;
				last_used_at: string | null;
				created_at: string;
			}>();
		return (results ?? []).map(rowToDeviceSummary);
	} catch {
		// Table absent before migration 0064 is applied on an older instance.
		return [];
	}
}

export async function revokeMobileDevice(
	db: D1Like,
	userId: string,
	deviceId: string,
	now = new Date()
): Promise<boolean> {
	const existing = await db
		.prepare(
			`SELECT id FROM mobile_sessions
			 WHERE id = ? AND user_id = ? AND revoked_at IS NULL
			 LIMIT 1`
		)
		.bind(deviceId, userId)
		.first<{ id: string }>();
	if (!existing) return false;

	const result = await db
		.prepare(
			`UPDATE mobile_sessions
			 SET revoked_at = ?
			 WHERE id = ? AND user_id = ? AND revoked_at IS NULL`
		)
		.bind(now.toISOString(), deviceId, userId)
		.run();
	const changes = (result as { meta?: { changes?: number }; changes?: number } | null)?.meta?.changes ??
		(result as { changes?: number } | null)?.changes;
	return typeof changes === 'number' ? changes > 0 : true;
}

export async function updateMobilePushToken(
	db: D1Like,
	userId: string,
	deviceId: string,
	input: { pushToken: string | null; pushPrefs?: Partial<MobilePushPrefs> },
	now = new Date()
): Promise<MobileDeviceSummary | null> {
	const current = await db
		.prepare(
			`SELECT id, device_name, platform, app_version, push_token, push_prefs, last_used_at, created_at
			 FROM mobile_sessions
			 WHERE id = ? AND user_id = ? AND revoked_at IS NULL
			 LIMIT 1`
		)
		.bind(deviceId, userId)
		.first<{
			id: string;
			device_name: string;
			platform: string;
			app_version: string | null;
			push_token: string | null;
			push_prefs: string;
			last_used_at: string | null;
			created_at: string;
		}>();
	if (!current) return null;

	const cleanToken =
		typeof input.pushToken === 'string' && input.pushToken.trim().length > 0
			? input.pushToken.trim().slice(0, MAX_PUSH_TOKEN_LENGTH)
			: null;
	const existingPrefs = parsePushPrefs(current.push_prefs);
	const mergedPrefs: MobilePushPrefs = {
		forms: typeof input.pushPrefs?.forms === 'boolean' ? input.pushPrefs.forms : existingPrefs.forms,
		orders: typeof input.pushPrefs?.orders === 'boolean' ? input.pushPrefs.orders : existingPrefs.orders,
		aiApprovals:
			typeof input.pushPrefs?.aiApprovals === 'boolean'
				? input.pushPrefs.aiApprovals
				: existingPrefs.aiApprovals,
		alerts: typeof input.pushPrefs?.alerts === 'boolean' ? input.pushPrefs.alerts : existingPrefs.alerts
	};
	const nowIso = now.toISOString();

	await db
		.prepare(
			`UPDATE mobile_sessions
			 SET push_token = ?, push_prefs = ?, last_used_at = ?
			 WHERE id = ? AND user_id = ? AND revoked_at IS NULL`
		)
		.bind(cleanToken, JSON.stringify(mergedPrefs), nowIso, deviceId, userId)
		.run();

	return rowToDeviceSummary({
		...current,
		push_token: cleanToken,
		push_prefs: JSON.stringify(mergedPrefs),
		last_used_at: nowIso
	});
}
