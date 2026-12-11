/**
 * LIGHTFRAME — Journal d'erreurs universel par site (serveur, navigateur, extensions satellites).
 *
 * Conçu pour rester léger et sûr en D1 :
 *  - déduplication par empreinte SHA-256 (`source|path|message`),
 *  - rédaction automatique des jetons/secrets éventuels avant stockage,
 *  - rétention bornée (14 jours, 300 entrées max par site).
 */
import type { D1Like } from '#lib/db/d1-adapter.js';

export type SiteErrorSource = 'server' | 'client' | 'satellite';
export type SiteErrorLevel = 'error' | 'warning';

export interface SiteErrorRecord {
	id: string;
	siteId: string;
	fingerprint: string;
	source: SiteErrorSource;
	level: SiteErrorLevel;
	statusCode: number | null;
	path: string;
	message: string;
	stack: string | null;
	context: string | null;
	occurrences: number;
	resolvedAt: string | null;
	firstSeenAt: string;
	lastSeenAt: string;
}

export interface RecordSiteErrorInput {
	siteId: string;
	source: SiteErrorSource;
	level?: SiteErrorLevel;
	statusCode?: number | null;
	path?: string;
	message: string;
	stack?: string | null;
	context?: Record<string, unknown> | string | null;
}

interface SiteErrorRow {
	id: string;
	site_id: string;
	fingerprint: string;
	source: string;
	level: string;
	status_code: number | null;
	path: string;
	message: string;
	stack: string | null;
	context: string | null;
	occurrences: number;
	resolved_at: string | null;
	first_seen_at: string;
	last_seen_at: string;
}

const MAX_MESSAGE_LEN = 600;
const MAX_STACK_LEN = 4000;
const MAX_PATH_LEN = 240;
const MAX_CONTEXT_LEN = 1000;
const MAX_ROWS_PER_SITE = 300;
const RETENTION_MS = 14 * 24 * 60 * 60 * 1000;

const SECRET_PATTERNS: ReadonlyArray<RegExp> = [
	/Bearer\s+[A-Za-z0-9._~+/=-]{8,}/gi,
	/(?:ghp|gho|github_pat|sk_live|sk_test|pk_live|re|sbp)_[A-Za-z0-9_-]{8,}/g,
	/(?:password|passwd|secret|token|authorization|cookie)\s*[:=]\s*[^\s,;'"&]{4,}/gi
];

/** Supprime les motifs ressemblant à des jetons ou secrets avant de journaliser un message ou une pile. */
export function redactErrorText(raw: string, maxLength: number): string {
	let cleaned = raw.replace(/\u0000/g, '').trim();
	for (const pattern of SECRET_PATTERNS) {
		cleaned = cleaned.replace(pattern, '[REDACTED]');
	}
	return cleaned.length > maxLength ? `${cleaned.slice(0, maxLength - 3)}...` : cleaned;
}

function normalizeErrorPath(raw: string | undefined): string {
	const trimmed = (raw ?? '/').trim();
	if (!trimmed) return '/';
	const withoutQuery = trimmed.split(/[?#]/, 1)[0] ?? '/';
	const path = withoutQuery.startsWith('/') ? withoutQuery : `/${withoutQuery}`;
	return path.slice(0, MAX_PATH_LEN);
}

function normalizeSource(raw: string): SiteErrorSource {
	if (raw === 'client' || raw === 'satellite') return raw;
	return 'server';
}

function normalizeLevel(raw: string | undefined): SiteErrorLevel {
	return raw === 'warning' ? 'warning' : 'error';
}

function toRecord(row: SiteErrorRow): SiteErrorRecord {
	return {
		id: row.id,
		siteId: row.site_id,
		fingerprint: row.fingerprint,
		source: normalizeSource(row.source),
		level: normalizeLevel(row.level),
		statusCode: row.status_code ?? null,
		path: row.path,
		message: row.message,
		stack: row.stack,
		context: row.context,
		occurrences: Number(row.occurrences ?? 1),
		resolvedAt: row.resolved_at,
		firstSeenAt: row.first_seen_at,
		lastSeenAt: row.last_seen_at
	};
}

async function computeFingerprint(source: SiteErrorSource, path: string, message: string): Promise<string> {
	// Normalise les identifiants variables (UUID, nombres longs) pour regrouper la même erreur.
	const normalizedMsg = message
		.replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, '<uuid>')
		.replace(/\b\d{4,}\b/g, '<num>')
		.slice(0, 240);
	const bytes = new TextEncoder().encode(`${source}|${path}|${normalizedMsg}`);
	const digest = await crypto.subtle.digest('SHA-256', bytes);
	return [...new Uint8Array(digest)]
		.slice(0, 16)
		.map((b) => b.toString(16).padStart(2, '0'))
		.join('');
}

function serializeContext(raw: Record<string, unknown> | string | null | undefined): string | null {
	if (!raw) return null;
	if (typeof raw === 'string') return redactErrorText(raw, MAX_CONTEXT_LEN) || null;
	try {
		return redactErrorText(JSON.stringify(raw), MAX_CONTEXT_LEN) || null;
	} catch {
		return null;
	}
}

/** Enregistre ou incrémente une erreur dans le journal du site. */
export async function recordSiteError(d1: D1Like, input: RecordSiteErrorInput): Promise<SiteErrorRecord | null> {
	const message = redactErrorText(input.message, MAX_MESSAGE_LEN);
	if (!input.siteId || !message) return null;

	const source = normalizeSource(input.source);
	const level = normalizeLevel(input.level);
	const path = normalizeErrorPath(input.path);
	const stack = input.stack ? redactErrorText(input.stack, MAX_STACK_LEN) : null;
	const context = serializeContext(input.context);
	const statusCode =
		typeof input.statusCode === 'number' && Number.isInteger(input.statusCode) && input.statusCode >= 100 && input.statusCode <= 599
			? input.statusCode
			: null;
	const fingerprint = await computeFingerprint(source, path, message);
	const now = new Date();
	const nowIso = now.toISOString();
	const id = crypto.randomUUID();

	await d1
		.prepare(
			`INSERT INTO site_errors (
				id, site_id, fingerprint, source, level, status_code, path, message, stack, context,
				occurrences, resolved_at, first_seen_at, last_seen_at
			) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, 1, NULL, ?11, ?11)
			ON CONFLICT(site_id, fingerprint) DO UPDATE SET
				level = excluded.level,
				status_code = COALESCE(excluded.status_code, site_errors.status_code),
				message = excluded.message,
				stack = COALESCE(excluded.stack, site_errors.stack),
				context = COALESCE(excluded.context, site_errors.context),
				occurrences = site_errors.occurrences + 1,
				resolved_at = NULL,
				last_seen_at = excluded.last_seen_at`
		)
		.bind(id, input.siteId, fingerprint, source, level, statusCode, path, message, stack, context, nowIso)
		.run();

	// Nettoyage opportuniste : rétention 14 jours + plafond par site.
	const cutoffIso = new Date(now.getTime() - RETENTION_MS).toISOString();
	await d1
		.prepare('DELETE FROM site_errors WHERE site_id = ?1 AND last_seen_at < ?2')
		.bind(input.siteId, cutoffIso)
		.run();
	await d1
		.prepare(
			`DELETE FROM site_errors
			 WHERE site_id = ?1 AND id NOT IN (
				SELECT id FROM site_errors WHERE site_id = ?1 ORDER BY last_seen_at DESC LIMIT ?2
			 )`
		)
		.bind(input.siteId, MAX_ROWS_PER_SITE)
		.run();

	const row = await d1
		.prepare('SELECT * FROM site_errors WHERE site_id = ?1 AND fingerprint = ?2')
		.bind(input.siteId, fingerprint)
		.first<SiteErrorRow>();
	return row ? toRecord(row) : null;
}

export async function listSiteErrors(
	d1: D1Like,
	siteId: string,
	options: { includeResolved?: boolean; source?: SiteErrorSource | 'all'; limit?: number } = {}
): Promise<SiteErrorRecord[]> {
	const limit = Math.max(1, Math.min(options.limit ?? 50, 200));
	const clauses = ['site_id = ?1'];
	const bindings: unknown[] = [siteId];

	if (!options.includeResolved) {
		clauses.push('resolved_at IS NULL');
	}
	if (options.source && options.source !== 'all') {
		bindings.push(options.source);
		clauses.push(`source = ?${bindings.length}`);
	}
	bindings.push(limit);

	const sql = `SELECT * FROM site_errors WHERE ${clauses.join(' AND ')} ORDER BY last_seen_at DESC LIMIT ?${bindings.length}`;
	const { results } = await d1.prepare(sql).bind(...bindings).all<SiteErrorRow>();
	return (results ?? []).map(toRecord);
}

export async function countOpenSiteErrors(d1: D1Like, siteId: string): Promise<number> {
	const row = await d1
		.prepare('SELECT COUNT(*) AS total FROM site_errors WHERE site_id = ?1 AND resolved_at IS NULL')
		.bind(siteId)
		.first<{ total: number }>();
	return Number(row?.total ?? 0);
}

export async function resolveSiteError(d1: D1Like, siteId: string, errorId: string): Promise<boolean> {
	const nowIso = new Date().toISOString();
	const result = await d1
		.prepare('UPDATE site_errors SET resolved_at = ?1 WHERE site_id = ?2 AND id = ?3')
		.bind(nowIso, siteId, errorId)
		.run();
	const changes = Number(
		(result as { meta?: { changes?: number }; changes?: number | bigint } | null)?.meta?.changes ??
			(result as { changes?: number | bigint } | null)?.changes ??
			0
	);
	return changes > 0;
}

export async function resolveAllSiteErrors(d1: D1Like, siteId: string): Promise<void> {
	await d1
		.prepare('UPDATE site_errors SET resolved_at = ?1 WHERE site_id = ?2 AND resolved_at IS NULL')
		.bind(new Date().toISOString(), siteId)
		.run();
}

export async function clearResolvedSiteErrors(d1: D1Like, siteId: string): Promise<void> {
	await d1.prepare('DELETE FROM site_errors WHERE site_id = ?1 AND resolved_at IS NOT NULL').bind(siteId).run();
}
