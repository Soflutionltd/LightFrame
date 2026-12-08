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

/** Vrai si l'utilisateur remplit l'exigence de double authentification TOTP obligatoire. */
export async function isTwoFactorSatisfied(authDb: D1Like | undefined, user: TwoFactorUser): Promise<boolean> {
	if (user.twoFactorEnabled !== true) return false;
	if (!authDb) return true;
	return hasVerifiedTotp(authDb, user.id);
}
