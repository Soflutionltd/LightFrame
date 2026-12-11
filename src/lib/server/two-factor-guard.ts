/**
 * LIGHTFRAME — Vérification serveur de la double authentification TOTP obligatoire.
 *
 * Un compte n'est considéré comme protégé que s'il a `twoFactorEnabled = true` ET un secret TOTP
 * vérifié dans la table `twoFactor` (un simple OTP e-mail ou un secret non vérifié ne suffit pas).
 */
import type { D1Like } from '#lib/db/d1-adapter.js';

export interface TwoFactorUser {
	id: string;
	twoFactorEnabled?: boolean | null;
}

/** Vrai si le compte possède un secret TOTP présent et vérifié (dans `totp_authenticators` ou `twoFactor`). */
export async function hasVerifiedTotp(authDb: D1Like, userId: string): Promise<boolean> {
	try {
		const multi = await authDb
			.prepare('SELECT id FROM totp_authenticators WHERE user_id = ? LIMIT 1')
			.bind(userId)
			.first<{ id: string }>();
		if (multi) return true;
	} catch {
		// Table absente avant application de la migration 0058 : repli sur `twoFactor`.
	}
	const row = await authDb
		.prepare('SELECT secret, verified FROM twoFactor WHERE userId = ? LIMIT 1')
		.bind(userId)
		.first<{ secret: string | null; verified: number | null }>();
	if (!row || typeof row.secret !== 'string' || row.secret.trim().length === 0) return false;
	return row.verified !== 0;
}

const VERIFIED_TOTP_CACHE_TTL_MS = 5 * 60 * 1000;
const VERIFIED_TOTP_CACHE_MAX_ENTRIES = 256;

/** Cache positif par isolat : évite 1 à 2 requêtes `AUTH_DB` à chaque clic dans l'admin. */
const verifiedTotpCache = new Map<string, number>();

export function invalidateVerifiedTotpCache(userId?: string): void {
	if (userId) verifiedTotpCache.delete(userId);
	else verifiedTotpCache.clear();
}

function rememberVerifiedTotp(userId: string, now: number): void {
	if (verifiedTotpCache.size >= VERIFIED_TOTP_CACHE_MAX_ENTRIES) {
		for (const [id, expiresAt] of verifiedTotpCache) {
			if (expiresAt <= now) verifiedTotpCache.delete(id);
		}
		if (verifiedTotpCache.size >= VERIFIED_TOTP_CACHE_MAX_ENTRIES) {
			verifiedTotpCache.clear();
		}
	}
	verifiedTotpCache.set(userId, now + VERIFIED_TOTP_CACHE_TTL_MS);
}

/** Vrai si l'utilisateur remplit l'exigence de double authentification TOTP obligatoire. */
export async function isTwoFactorSatisfied(
	authDb: D1Like | undefined,
	user: TwoFactorUser,
	options: { useCache?: boolean } = {}
): Promise<boolean> {
	if (user.twoFactorEnabled !== true) return false;
	if (!authDb) return true;
	const now = Date.now();
	if (options.useCache) {
		const cachedUntil = verifiedTotpCache.get(user.id);
		if (cachedUntil !== undefined && cachedUntil > now) return true;
	}
	const verified = await hasVerifiedTotp(authDb, user.id);
	if (verified && options.useCache) {
		rememberVerifiedTotp(user.id, now);
	}
	return verified;
}

/**
 * Retire tout cookie « appareil de confiance » (`*trust_device`) d'un en-tête Cookie HTTP.
 * Empêche un ancien cookie résiduel de court-circuiter la vérification 2FA à la connexion.
 */
export function stripTrustDeviceCookie(cookieHeader: string | null): string | null {
	if (!cookieHeader) return null;
	const kept = cookieHeader
		.split(';')
		.map((part) => part.trim())
		.filter((part) => {
			if (!part) return false;
			const eq = part.indexOf('=');
			const name = (eq === -1 ? part : part.slice(0, eq)).trim().toLowerCase();
			return !name.endsWith('trust_device');
		});
	return kept.length > 0 ? kept.join('; ') : null;
}
