/**
 * LIGHTFRAME - Sécurité : journal des événements (D1).
 *
 * Adresse IP lue dans `cf-connecting-ip`, posée par Cloudflare et non falsifiable par le visiteur.
 * Conservation 6 mois (purge par le contrôle automatique).
 */
import { env } from 'cloudflare:workers';
import type { D1Like } from '#lib/db/d1-adapter.js';
import {
	SECURITY_EVENTS,
	type SecurityEvent,
	type SecurityEventKind,
	type SecuritySeverity
} from '#lib/types/security.js';

export const SECURITY_RETENTION_DAYS = 183;
/** Échecs sur une même adresse e-mail, toutes adresses IP confondues, avant blocage. */
export const LOCK_FAILURES = 10;
export const LOCK_MINUTES = 15;
/** Code de l'erreur renvoyée à une adresse bloquée, lu par le journal pour la distinguer du limiteur par IP. */
export const LOGIN_LOCKED_CODE = 'LOGIN_LOCKED';

/** Les tables de sécurité vivent dans la base des comptes, à côté de celles de Better Auth. */
export function securityDb(): D1Like | null {
	return env.AUTH_DB ?? null;
}

export type RequestContext = {
	ip: string | null;
	country: string | null;
	userAgent: string | null;
	path: string;
};

type ContextSource = {
	request: Request;
	url: URL;
	platform?: { cf?: { country?: unknown } } | undefined;
};

export function requestContext(event: ContextSource): RequestContext {
	const country = event.platform?.cf?.country ?? (event.request as Request & { cf?: { country?: unknown } }).cf?.country;
	return {
		ip: event.request.headers.get('cf-connecting-ip'),
		country: typeof country === 'string' && country !== 'XX' ? country : null,
		userAgent: event.request.headers.get('user-agent')?.slice(0, 300) ?? null,
		path: event.url.pathname.slice(0, 300)
	};
}

export type NewSecurityEvent = {
	kind: SecurityEventKind;
	context: RequestContext;
	siteId?: string | null;
	userId?: string | null;
	email?: string | null;
	detail?: Record<string, unknown>;
	now?: Date;
};

export async function recordSecurityEvent(db: D1Like, event: NewSecurityEvent): Promise<void> {
	const severity: SecuritySeverity = SECURITY_EVENTS[event.kind].severity;
	await db
		.prepare(
			`INSERT INTO security_events (id, site_id, user_id, email, kind, severity, ip, country, user_agent, path, detail, created_at)
			 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
		)
		.bind(
			crypto.randomUUID(),
			event.siteId ?? null,
			event.userId ?? null,
			event.email?.trim().toLowerCase().slice(0, 254) ?? null,
			event.kind,
			severity,
			event.context.ip,
			event.context.country,
			event.context.userAgent,
			event.context.path,
			JSON.stringify(event.detail ?? {}),
			(event.now ?? new Date()).toISOString()
		)
		.run();
}

/** Connexion bloquée quand une adresse e-mail cumule trop d'échecs récents, d'où qu'ils viennent. */
export async function isLoginLocked(db: D1Like, email: string, now = new Date()): Promise<boolean> {
	const since = new Date(now.getTime() - LOCK_MINUTES * 60_000).toISOString();
	const row = await db
		.prepare(
			`SELECT COUNT(*) AS failures FROM security_events
			 WHERE email = ? AND kind IN ('login_failed', 'twofa_failed') AND created_at >= ?`
		)
		.bind(email.trim().toLowerCase(), since)
		.first<{ failures: number }>();
	return (row?.failures ?? 0) >= LOCK_FAILURES;
}

type EventRow = {
	id: string;
	kind: SecurityEventKind;
	severity: SecuritySeverity;
	email: string | null;
	ip: string | null;
	country: string | null;
	user_agent: string | null;
	path: string | null;
	detail: string;
	created_at: string;
};

/**
 * Périmètre d'un site : ses événements et ceux des comptes de ses membres. Les tentatives sans
 * compte connu (adresse inventée) n'en font partie que sur une instance d'un seul site : ailleurs,
 * elles concernent tous les clients.
 */
export type SecurityScope = { siteId: string; userIds: string[]; includeAnonymous: boolean };

function scopeSql(scope: SecurityScope): { sql: string; params: string[] } {
	const users = scope.userIds.length ? scope.userIds : [''];
	const anonymous = scope.includeAnonymous ? ' OR user_id IS NULL' : '';
	return {
		sql: `(site_id = ? OR (site_id IS NULL AND (user_id IN (${users.map(() => '?').join(', ')})${anonymous})))`,
		params: [scope.siteId, ...users]
	};
}

export async function listSecurityEvents(
	db: D1Like,
	scope: SecurityScope,
	input: { since: string; limit: number }
): Promise<SecurityEvent[]> {
	const where = scopeSql(scope);
	const rows = await db
		.prepare(
			`SELECT id, kind, severity, email, ip, country, user_agent, path, detail, created_at FROM security_events
			 WHERE created_at >= ? AND ${where.sql}
			 ORDER BY created_at DESC LIMIT ?`
		)
		.bind(input.since, ...where.params, input.limit)
		.all<EventRow>();
	return (rows.results ?? [])
		.filter((row) => row.kind in SECURITY_EVENTS)
		.map((row) => ({
			id: row.id,
			kind: row.kind,
			severity: row.severity,
			email: row.email,
			ip: row.ip,
			country: row.country,
			userAgent: row.user_agent,
			path: row.path,
			detail: JSON.parse(row.detail) as Record<string, unknown>,
			createdAt: row.created_at
		}));
}

export async function countSecurityEvents(
	db: D1Like,
	scope: SecurityScope,
	kinds: SecurityEventKind[],
	since: string
): Promise<Record<string, number>> {
	const where = scopeSql(scope);
	const rows = await db
		.prepare(
			`SELECT kind, COUNT(*) AS n FROM security_events
			 WHERE created_at >= ? AND kind IN (${kinds.map(() => '?').join(', ')}) AND ${where.sql} GROUP BY kind`
		)
		.bind(since, ...kinds, ...where.params)
		.all<{ kind: string; n: number }>();
	return Object.fromEntries((rows.results ?? []).map((row) => [row.kind, row.n]));
}

/** Efface ce qui dépasse la durée de conservation (journal, sondes, contrôles). */
export async function purgeSecurityData(db: D1Like, now = new Date()): Promise<void> {
	const cutoff = new Date(now.getTime() - SECURITY_RETENTION_DAYS * 86_400_000).toISOString();
	await db.prepare('DELETE FROM security_events WHERE created_at < ?').bind(cutoff).run();
	await db.prepare('DELETE FROM security_probes WHERE day < ?').bind(cutoff.slice(0, 10)).run();
	await db.prepare('DELETE FROM security_scans WHERE created_at < ?').bind(cutoff).run();
}
