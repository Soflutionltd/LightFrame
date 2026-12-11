/**
 * LIGHTFRAME — Détection et garde-fous de la toute première installation (First-Run Setup Wizard).
 *
 * Tant que la base ne contient aucun compte utilisateur :
 * - Les routes d'administration et l'accueil redirigent vers `/setup`.
 * - Si un secret `SETUP_TOKEN` est configuré dans l'environnement (généré par `install.mjs`),
 *   seule la personne disposant du lien `/setup?token=...` ou du code peut créer le compte propriétaire.
 * - Dès qu'un premier compte existe, la création initiale se verrouille définitivement.
 */
import type { D1Like } from '#lib/db/d1-adapter.js';

export const FIRST_RUN_COMPLETED_KEY = 'first_run_completed';
export const SETUP_TOKEN_COOKIE = 'lf_setup_token';
export const SETUP_TOKEN_HEADER = 'x-lightframe-setup-token';

export type SetupStep = 'account' | 'twofa' | 'site' | 'email' | 'ai' | 'done';

const SETUP_REDIRECT_EXEMPT_PREFIXES = [
	'/setup',
	'/api/',
	'/oauth/',
	'/_app/',
	'/r2/',
	'/favicon',
	'/robots.txt',
	'/sitemap.xml',
	'/manifest.webmanifest',
	'/.well-known/'
];

/**
 * Mémorise qu'au moins un utilisateur existe déjà dans cette instance pour éviter
 * un `SELECT 1 FROM user` à chaque requête anonyme une fois l'installation faite.
 */
let cachedHasUsers = false;

export function resetFirstRunCache(): void {
	cachedHasUsers = false;
}

export function markInstanceHasUsers(): void {
	cachedHasUsers = true;
}

export async function hasAnyUser(authDb: D1Like | undefined, options: { useCache?: boolean } = {}): Promise<boolean> {
	if (!authDb) return true;
	if (options.useCache && cachedHasUsers) return true;
	try {
		const row = await authDb.prepare('SELECT 1 AS present FROM user LIMIT 1').first<{ present: number }>();
		const present = Boolean(row);
		if (present) cachedHasUsers = true;
		return present;
	} catch {
		// Base non migrée ou inaccessible : ne pas ouvrir une faille de création.
		return true;
	}
}

export async function isFirstRunCompleted(db: D1Like | undefined): Promise<boolean> {
	if (!db) return false;
	try {
		const row = await db
			.prepare('SELECT value FROM instance_settings WHERE key = ?1 LIMIT 1')
			.bind(FIRST_RUN_COMPLETED_KEY)
			.first<{ value: string }>();
		return row?.value === 'true';
	} catch {
		return false;
	}
}

export async function markFirstRunCompleted(db: D1Like): Promise<void> {
	const now = new Date().toISOString();
	await db
		.prepare(
			`INSERT INTO instance_settings (key, value, updated_at) VALUES (?1, 'true', ?2)
			 ON CONFLICT(key) DO UPDATE SET value = 'true', updated_at = excluded.updated_at`
		)
		.bind(FIRST_RUN_COMPLETED_KEY, now)
		.run();
}

export function configuredSetupToken(env?: Record<string, unknown>): string | null {
	const value = env?.SETUP_TOKEN;
	if (typeof value !== 'string') return null;
	const trimmed = value.trim();
	return trimmed.length > 0 ? trimmed : null;
}

/** Comparaison en temps constant compatible Workers + Node (sans `node:crypto`). */
export function timingSafeEqualStrings(a: string, b: string): boolean {
	const encoder = new TextEncoder();
	const bytesA = encoder.encode(a);
	const bytesB = encoder.encode(b);
	const maxLen = Math.max(bytesA.length, bytesB.length);
	let diff = bytesA.length ^ bytesB.length;
	for (let i = 0; i < maxLen; i += 1) {
		diff |= (bytesA[i] ?? 0) ^ (bytesB[i] ?? 0);
	}
	return diff === 0;
}

export function extractSetupTokenFromCookieHeader(cookieHeader: string | null | undefined): string | null {
	if (!cookieHeader) return null;
	for (const part of cookieHeader.split(';')) {
		const trimmed = part.trim();
		if (!trimmed) continue;
		const eq = trimmed.indexOf('=');
		if (eq === -1) continue;
		const name = trimmed.slice(0, eq).trim();
		if (name !== SETUP_TOKEN_COOKIE) continue;
		const rawValue = trimmed.slice(eq + 1).trim();
		try {
			return decodeURIComponent(rawValue);
		} catch {
			return rawValue;
		}
	}
	return null;
}

export function isSetupTokenAuthorized(input: {
	expected: string | null;
	provided?: string | null;
	cookie?: string | null;
	header?: string | null;
}): boolean {
	if (!input.expected) return true;
	const candidates = [input.provided, input.header, input.cookie];
	for (const candidate of candidates) {
		if (typeof candidate === 'string' && candidate.length > 0 && timingSafeEqualStrings(candidate.trim(), input.expected)) {
			return true;
		}
	}
	return false;
}

/** Vrai pour les pages HTML devant rediriger vers `/setup` tant qu'aucun compte n'existe. */
export function shouldRedirectToFirstRunSetup(pathname: string): boolean {
	for (const prefix of SETUP_REDIRECT_EXEMPT_PREFIXES) {
		if (pathname === prefix || pathname.startsWith(prefix)) return false;
	}
	return true;
}

/** Calcule l'étape réelle du wizard `/setup` à partir de l'état en base. */
export function computeSetupStep(state: {
	hasUsers: boolean;
	authed: boolean;
	twoFactorSatisfied: boolean;
	siteId: string | null;
	completed: boolean;
	requestedStep?: string | null;
}): SetupStep {
	if (!state.hasUsers || !state.authed) return 'account';
	if (!state.twoFactorSatisfied) return 'twofa';
	if (!state.siteId) return 'site';
	if (state.requestedStep === 'email') return 'email';
	if (state.requestedStep === 'ai') return 'ai';
	if (state.completed) return 'done';
	return 'email';
}
