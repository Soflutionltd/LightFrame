/**
 * LIGHTFRAME — Suivi durable de la dernière activité d'un membre (date + nature de l'action).
 *
 * Enregistre la dernière action authentifiée directement sur la ligne `user` afin que la
 * colonne « Dernière activité » de la page Membres reste exacte après une déconnexion
 * (Better Auth supprime la ligne dans `session` au sign-out) et au-delà de la rétention
 * de 6 mois du journal `security_events`.
 */
import type { D1Like } from '#lib/db/d1-adapter.js';
import { isMemberActivityKind, type MemberActivityKind } from '#lib/utils/member-activity.js';

const TWO_FACTOR_VERIFY_PATHS = new Set([
	'/two-factor/verify-totp',
	'/two-factor/verify-otp',
	'/two-factor/verify-backup-code'
]);

const MUTATING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

/** Événements du journal de sécurité qui prouvent une vraie action authentifiée du compte. */
export const AUTHENTICATED_SECURITY_EVENT_KINDS = [
	'login_success',
	'twofa_enabled',
	'twofa_disabled',
	'password_changed',
	'email_changed',
	'sessions_revoked',
	'api_key_created',
	'api_key_revoked',
	'domain_changed',
	'preview_links_revoked',
	'site_ownership_transferred',
	'super_admin_transfer_requested',
	'super_admin_transfer_cancelled'
] as const;

const SECURITY_TO_ACTIVITY: Record<string, MemberActivityKind> = {
	login_success: 'login',
	twofa_enabled: 'twofa_updated',
	twofa_disabled: 'twofa_updated',
	password_changed: 'password_changed',
	email_changed: 'email_changed',
	sessions_revoked: 'sessions_revoked',
	api_key_created: 'security_updated',
	api_key_revoked: 'security_updated',
	domain_changed: 'domain_updated',
	preview_links_revoked: 'security_updated',
	site_ownership_transferred: 'members_updated',
	super_admin_transfer_requested: 'members_updated',
	super_admin_transfer_cancelled: 'members_updated'
};

export function securityEventToActivityKind(kind: string | null | undefined): MemberActivityKind | null {
	if (!kind) return null;
	return SECURITY_TO_ACTIVITY[kind] ?? null;
}

/** Classe une réponse Better Auth réussie en activité lisible pour la page Membres. */
export function classifyAuthActivity(input: {
	authPath: string;
	status: number;
	body: Record<string, unknown> | null;
	enablingTwoFactor: boolean;
}): MemberActivityKind | null {
	const { authPath, status, body } = input;
	if (status < 200 || status >= 300) return null;
	if (authPath === '/sign-in/email' || authPath === '/sign-in/username') {
		return body?.twoFactorRedirect === true ? null : 'login';
	}
	if (TWO_FACTOR_VERIFY_PATHS.has(authPath)) {
		return input.enablingTwoFactor ? 'twofa_updated' : 'login';
	}
	switch (authPath) {
		case '/sign-out':
			return 'logout';
		case '/change-password':
			return 'password_changed';
		case '/change-email':
			return 'email_changed';
		case '/two-factor/disable':
			return 'twofa_updated';
		case '/revoke-sessions':
		case '/revoke-other-sessions':
			return 'sessions_revoked';
		default:
			return null;
	}
}

/**
 * Classe une mutation authentifiée (API ou action de formulaire SvelteKit) en activité lisible.
 * Ignore les lectures, les erreurs et les battements de présence/télémétrie.
 */
export function classifyAppActivity(input: {
	pathname: string;
	method: string;
	status: number;
}): MemberActivityKind | null {
	const { pathname, method, status } = input;
	if (!MUTATING_METHODS.has(method.toUpperCase())) return null;
	const ok = (status >= 200 && status < 300) || status === 303;
	if (!ok) return null;

	// Bruits de fond et routes non liées à une action volontaire du membre.
	if (
		pathname.startsWith('/api/auth/') ||
		pathname.startsWith('/api/collect') ||
		pathname.startsWith('/api/internal/') ||
		pathname.startsWith('/api/lightframe/') ||
		pathname.startsWith('/api/v1/') ||
		pathname.startsWith('/api/linked/') ||
		pathname.startsWith('/api/preferences') ||
		/^\/api\/sites\/[^/]+\/presence(\/|$)/.test(pathname)
	) {
		return null;
	}

	if (pathname.startsWith('/api/account/two-factor')) return 'twofa_updated';
	if (pathname.startsWith('/api/settings/api-keys')) return 'security_updated';
	if (/^\/api\/pages\/[^/]+\/publish(\/|$)/.test(pathname)) return 'page_published';
	if (/^\/api\/pages(\/|$)/.test(pathname)) return 'page_updated';

	// Routes API par site : /api/sites/<siteId>/<section>...
	const apiSite = pathname.match(/^\/api\/sites\/[^/]+(?:\/([^/]+))?/);
	if (apiSite) {
		const section = apiSite[1] ?? '';
		switch (section) {
			case 'pages':
			case 'ai':
				return 'page_updated';
			case 'posts':
				return 'post_updated';
			case 'media':
				return 'media_updated';
			case 'menus':
				return 'menu_updated';
			case 'collections':
				return 'collection_updated';
			case 'fonts':
				return 'styles_updated';
			case 'translations':
				return 'translations_updated';
			case 'preview-link':
				return 'security_updated';
			case 'ai-settings':
			case 'publish-settings':
			case '':
				return 'settings_updated';
			default:
				return 'settings_updated';
		}
	}

	// Actions de formulaire dans l'interface d'administration : /admin/<section> ou /app/sites/<id>/<section>
	const adminMatch = pathname.match(/^(?:\/app\/sites\/[^/]+|\/admin)(?:\/([^/]+))?/);
	if (adminMatch) {
		const section = adminMatch[1] ?? '';
		if (section === 'login' || section === 'verify' || section === '2fa-setup') return null;
		switch (section) {
			case 'pages':
			case 'editor':
			case 'comments':
				return 'page_updated';
			case 'blog':
				return 'post_updated';
			case 'media':
				return 'media_updated';
			case 'menus':
				return 'menu_updated';
			case 'collections':
				return 'collection_updated';
			case 'styles':
			case 'appearance':
				return 'styles_updated';
			case 'users':
				return 'members_updated';
			case 'domain':
				return 'domain_updated';
			case 'seo':
				return 'seo_updated';
			case 'translations':
				return 'translations_updated';
			case 'extensions':
				return 'extensions_updated';
			case 'backups':
				return 'backup_updated';
			case 'security':
				return 'security_updated';
			case 'settings':
			case 'profile':
			case 'connect':
			case 'updates':
			case 'speed':
			case 'tools':
				return 'settings_updated';
			default:
				return section ? 'settings_updated' : null;
		}
	}

	return null;
}

/** Enregistre la dernière action connue d'un compte (sans jamais faire échouer la requête appelante). */
export async function recordMemberActivity(
	authDb: D1Like,
	userId: string,
	kind: MemberActivityKind,
	now = new Date()
): Promise<void> {
	try {
		await authDb
			.prepare('UPDATE user SET last_active_at = ?, last_activity_kind = ? WHERE id = ?')
			.bind(now.toISOString(), kind, userId)
			.run();
	} catch {
		// Colonnes absentes avant application de la migration 0059 : ignoré silencieusement.
	}
}

/**
 * Met à jour la date de dernière activité lors du rafraîchissement glissant de session,
 * sans écraser une action plus précise déjà enregistrée.
 */
export async function touchMemberActivity(authDb: D1Like, userId: string, now = new Date()): Promise<void> {
	try {
		await authDb
			.prepare("UPDATE user SET last_active_at = ?, last_activity_kind = COALESCE(last_activity_kind, 'session') WHERE id = ?")
			.bind(now.toISOString(), userId)
			.run();
	} catch {
		// Colonnes absentes avant application de la migration 0059 : ignoré silencieusement.
	}
}

/** Convertit une date SQLite (`YYYY-MM-DD HH:MM:SS`) ou ISO UTC en millisecondes comparables. */
export function parseActivityMs(value: string | null | undefined): number {
	if (!value) return Number.NaN;
	const normalized = /^\d{4}-\d{2}-\d{2} \d{2}:/.test(value) ? `${value.replace(' ', 'T')}Z` : value;
	return Date.parse(normalized);
}

export interface ActivityCandidate {
	at: string | null | undefined;
	kind: MemberActivityKind | null;
}

export interface ResolvedMemberActivity {
	lastActiveAt: string | null;
	lastActivityKind: MemberActivityKind | null;
}

/**
 * Choisit la source d'activité la plus récente parmi la colonne durable `user`, les sessions
 * en cours et le journal de sécurité. En cas d'égalité de date, privilégie une action précise
 * plutôt que le marqueur générique `session`.
 */
export function resolveLatestActivity(input: {
	storedAt: string | null | undefined;
	storedKind: string | null | undefined;
	sessionAt: string | null | undefined;
	securityEventAt: string | null | undefined;
	securityEventKind: string | null | undefined;
}): ResolvedMemberActivity {
	const storedKind = isMemberActivityKind(input.storedKind) ? input.storedKind : null;
	const eventKind = securityEventToActivityKind(input.securityEventKind);
	const candidates: ActivityCandidate[] = [
		{ at: input.storedAt, kind: storedKind },
		{ at: input.securityEventAt, kind: eventKind },
		{ at: input.sessionAt, kind: storedKind ?? eventKind ?? 'session' }
	];

	let best: { at: string; ms: number; kind: MemberActivityKind | null; specific: boolean } | null = null;
	for (const candidate of candidates) {
		if (!candidate.at) continue;
		const ms = parseActivityMs(candidate.at);
		if (!Number.isFinite(ms)) continue;
		const specific = candidate.kind !== null && candidate.kind !== 'session';
		if (
			!best ||
			ms > best.ms ||
			(ms === best.ms && specific && !best.specific)
		) {
			best = { at: candidate.at, ms, kind: candidate.kind, specific };
		}
	}

	if (!best) return { lastActiveAt: null, lastActivityKind: null };
	return { lastActiveAt: best.at, lastActivityKind: best.kind };
}
