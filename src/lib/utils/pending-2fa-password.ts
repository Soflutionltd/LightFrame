/**
 * LIGHTFRAME — Mémoire vive éphémère pour enchaîner connexion/inscription -> /admin/2fa-setup
 * sans redemander immédiatement le mot de passe à l'utilisateur.
 *
 * Sécurité :
 * - Conservé uniquement en mémoire JS du navigateur (jamais dans localStorage, sessionStorage ou URL).
 * - Consommé une seule fois (effacé dès lecture) et expiré automatiquement au bout de 5 minutes.
 */

export const PENDING_2FA_PASSWORD_TTL_MS = 5 * 60 * 1000;

interface PendingPasswordEntry {
	value: string;
	expiresAt: number;
}

let pendingEntry: PendingPasswordEntry | null = null;

export function rememberPending2faPassword(password: string, now = Date.now()): void {
	if (!password) {
		pendingEntry = null;
		return;
	}
	pendingEntry = {
		value: password,
		expiresAt: now + PENDING_2FA_PASSWORD_TTL_MS
	};
}

export function consumePending2faPassword(now = Date.now()): string | null {
	const entry = pendingEntry;
	pendingEntry = null;
	if (!entry || now > entry.expiresAt) return null;
	return entry.value;
}

export function clearPending2faPassword(): void {
	pendingEntry = null;
}
