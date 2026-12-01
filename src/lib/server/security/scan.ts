/**
 * LIGHTFRAME - Sécurité : contrôle automatique, toutes les heures et à la demande.
 *
 * L'équivalent d'un antivirus pour un site sans fichier exécutable : on vérifie que le contenu
 * publié ne contient pas de code, que personne n'a été ajouté ni aucune clé créée à l'insu du
 * propriétaire, et on relit le journal de l'heure écoulée. Le propriétaire reçoit un e-mail
 * pour tout point à vérifier, au plus une fois par jour et par point.
 */
import type { D1Like } from '#lib/db/d1-adapter.js';
import { ACCEPTED_MEDIA_TYPES } from '#lib/db/media-type.js';
import type { FindingContentKind, ScanFinding, SecurityScan, SuspiciousCodeKind } from '#lib/types/security.js';
import { listSecurityEvents, purgeSecurityData, recordSecurityEvent, type SecurityScope } from './events.js';

export type ScanSnapshot = { memberIds: string[]; apiKeyIds: string[] };
export type ScanSite = { id: string; name: string; user_id: string };

const LOGIN_SPIKE = 20;
const REFUSED_UPLOADS = 5;
const STALE_KEY_DAYS = 90;
const ALERT_COOLDOWN_HOURS = 24;

const SUSPICIOUS_CODE: Array<[RegExp, SuspiciousCodeKind]> = [
	[/<script\b/i, 'script'],
	[/javascript:/i, 'javascript_url'],
	[/<[a-z][^>]*\son[a-z]+\s*=/i, 'event_handler'],
	[/<(?:object|embed)\b/i, 'embed'],
	[/<iframe\b/i, 'iframe']
];

/** Premier motif de code trouvé dans un contenu publié, ou null. */
export function suspiciousCode(content: string | null): SuspiciousCodeKind | null {
	if (!content) return null;
	for (const [pattern, kind] of SUSPICIOUS_CODE) {
		if (pattern.test(content)) return kind;
	}
	return null;
}

type ContentRow = { id: string; title: string; body: string | null };

async function publishedContent(db: D1Like, siteId: string): Promise<Array<ContentRow & { kind: FindingContentKind }>> {
	const queries: Array<[FindingContentKind, string]> = [
		['page', 'SELECT id, title, published_content AS body FROM pages WHERE site_id = ? AND published_content IS NOT NULL'],
		['post', "SELECT id, title, content AS body FROM posts WHERE site_id = ? AND status = 'published'"],
		['artwork', "SELECT id, title, description AS body FROM artworks WHERE site_id = ? AND status IN ('published', 'sold')"],
		['menu', 'SELECT id, name AS title, published_items AS body FROM menus WHERE site_id = ? AND published_items IS NOT NULL'],
		[
			'collection_item',
			`SELECT i.id, c.name AS title, i.data AS body FROM collection_items i JOIN collections c ON c.id = i.collection_id
			 WHERE c.site_id = ? AND i.status = 'published'`
		]
	];
	const rows: Array<ContentRow & { kind: FindingContentKind }> = [];
	for (const [kind, query] of queries) {
		const result = await db.prepare(query).bind(siteId).all<ContentRow>();
		rows.push(...(result.results ?? []).map((row) => ({ ...row, kind })));
	}
	return rows;
}

type MemberRow = { user_id: string; role: string };
type UserRow = { id: string; email: string; twoFactorEnabled: number | null; locale: string | null };

export async function siteMembers(content: D1Like, site: ScanSite): Promise<MemberRow[]> {
	const rows = await content.prepare('SELECT user_id, role FROM site_members WHERE site_id = ?').bind(site.id).all<MemberRow>();
	const members = (rows.results ?? []).filter((row) => row.user_id !== site.user_id);
	return [{ user_id: site.user_id, role: 'owner' }, ...members];
}

export async function usersById(auth: D1Like, ids: string[]): Promise<Map<string, UserRow>> {
	if (!ids.length) return new Map();
	const rows = await auth
		.prepare(`SELECT id, email, twoFactorEnabled, locale FROM user WHERE id IN (${ids.map(() => '?').join(', ')})`)
		.bind(...ids)
		.all<UserRow>();
	return new Map((rows.results ?? []).map((row) => [row.id, row]));
}

export async function scanSite(input: {
	content: D1Like;
	auth: D1Like;
	site: ScanSite;
	previous: { createdAt: string; snapshot: ScanSnapshot } | null;
	includeAnonymous: boolean;
	now: Date;
}): Promise<{ findings: ScanFinding[]; snapshot: ScanSnapshot }> {
	const { content, auth, site, previous, now } = input;
	const findings: ScanFinding[] = [];

	for (const row of await publishedContent(content, site.id)) {
		const code = suspiciousCode(row.body);
		if (code) {
			findings.push({
				key: `content:${row.id}`,
				level: 'critical',
				code: 'content_code',
				params: { kind: row.kind, name: row.title, pattern: code }
			});
		}
	}

	const members = await siteMembers(content, site);
	const users = await usersById(auth, members.map((member) => member.user_id));
	const withoutTwoFactor = members.filter((member) => users.get(member.user_id)?.twoFactorEnabled !== 1);
	if (withoutTwoFactor.length) {
		findings.push({
			key: 'members-without-2fa',
			level: 'info',
			code: 'members_without_2fa',
			params: {
				count: withoutTwoFactor.length,
				emails: withoutTwoFactor.map((member) => users.get(member.user_id)?.email ?? member.user_id)
			}
		});
	}

	const memberIds = members.map((member) => member.user_id);
	const keys = await content
		.prepare(
			`SELECT id, name, user_id, last_used_at, created_at FROM api_keys
			 WHERE revoked_at IS NULL AND (site_id = ? OR (site_id IS NULL AND user_id IN (${memberIds.map(() => '?').join(', ')})))`
		)
		.bind(site.id, ...memberIds)
		.all<{ id: string; name: string; user_id: string; last_used_at: string | null; created_at: string }>();
	const apiKeys = keys.results ?? [];

	if (previous) {
		const knownMembers = new Set(previous.snapshot.memberIds);
		for (const member of members.filter((item) => !knownMembers.has(item.user_id))) {
			findings.push({
				key: `new-member:${member.user_id}`,
				level: 'warning',
				code: 'new_member',
				params: { email: users.get(member.user_id)?.email ?? member.user_id, role: member.role }
			});
		}
		const knownKeys = new Set(previous.snapshot.apiKeyIds);
		for (const key of apiKeys.filter((item) => !knownKeys.has(item.id))) {
			findings.push({
				key: `new-api-key:${key.id}`,
				level: 'warning',
				code: 'new_api_key',
				params: { name: key.name, email: users.get(key.user_id)?.email ?? key.user_id }
			});
		}
	}

	const staleBefore = new Date(now.getTime() - STALE_KEY_DAYS * 86_400_000).toISOString();
	for (const key of apiKeys.filter((item) => (item.last_used_at ?? item.created_at) < staleBefore)) {
		findings.push({
			key: `stale-api-key:${key.id}`,
			level: 'info',
			code: 'stale_api_key',
			params: { name: key.name, days: STALE_KEY_DAYS }
		});
	}

	const media = await content
		.prepare(
			`SELECT id, original_name, type FROM media WHERE site_id = ? AND type NOT IN (${ACCEPTED_MEDIA_TYPES.map(() => '?').join(', ')})`
		)
		.bind(site.id, ...ACCEPTED_MEDIA_TYPES)
		.all<{ id: string; original_name: string; type: string }>();
	for (const file of media.results ?? []) {
		findings.push({
			key: `media-type:${file.id}`,
			level: 'critical',
			code: 'forbidden_media',
			params: { name: file.original_name, type: file.type }
		});
	}

	const dayAgo = new Date(now.getTime() - 86_400_000).toISOString();
	const windowStart = previous && previous.createdAt > dayAgo ? previous.createdAt : new Date(now.getTime() - 3_600_000).toISOString();
	const scope: SecurityScope = { siteId: site.id, userIds: memberIds, includeAnonymous: input.includeAnonymous };
	const recent = await listSecurityEvents(auth, scope, { since: windowStart, limit: 2000 });

	const failures = recent.filter((event) => event.kind === 'login_failed' || event.kind === 'twofa_failed');
	if (failures.length >= LOGIN_SPIKE) {
		const countries = new Set(failures.flatMap((event) => (event.country ? [event.country] : [])));
		findings.push({
			key: 'login-spike',
			level: 'warning',
			code: 'login_spike',
			params: { count: failures.length, countries: [...countries] }
		});
	}
	const refused = recent.filter((event) => event.kind === 'upload_refused');
	if (refused.length >= REFUSED_UPLOADS) {
		findings.push({
			key: 'upload-refused',
			level: 'warning',
			code: 'uploads_refused',
			params: { count: refused.length }
		});
	}
	for (const event of recent) {
		if (event.kind !== 'twofa_disabled' && event.kind !== 'email_changed') continue;
		findings.push({
			key: `${event.kind}:${event.id}`,
			level: 'critical',
			code: event.kind,
			params: { email: event.email, country: event.country }
		});
	}

	const seen = new Set<string>();
	for (const event of recent.filter((item) => item.kind === 'login_success')) {
		if (!event.country) continue;
		const user = members.find((member) => users.get(member.user_id)?.email === event.email);
		const pair = `${event.email}|${event.country}`;
		if (!user || seen.has(pair)) continue;
		seen.add(pair);
		const history = await auth
			.prepare(
				`SELECT COUNT(*) AS total, SUM(CASE WHEN country = ? THEN 1 ELSE 0 END) AS same FROM security_events
				 WHERE user_id = ? AND kind = 'login_success' AND created_at < ?`
			)
			.bind(event.country, user.user_id, windowStart)
			.first<{ total: number; same: number | null }>();
		if ((history?.total ?? 0) > 0 && !history?.same) {
			findings.push({
				key: `new-country:${user.user_id}:${event.country}`,
				level: 'warning',
				code: 'new_country',
				params: { email: event.email ?? user.user_id, country: event.country }
			});
		}
	}

	return { findings, snapshot: { memberIds, apiKeyIds: apiKeys.map((key) => key.id) } };
}

export async function latestScan(auth: D1Like, siteId: string): Promise<(SecurityScan & { snapshot: ScanSnapshot }) | null> {
	const row = await auth
		.prepare('SELECT id, source, findings, snapshot, created_at FROM security_scans WHERE site_id = ? ORDER BY created_at DESC LIMIT 1')
		.bind(siteId)
		.first<{ id: string; source: 'schedule' | 'manual'; findings: string; snapshot: string; created_at: string }>();
	if (!row) return null;
	return {
		id: row.id,
		source: row.source,
		findings: JSON.parse(row.findings) as ScanFinding[],
		snapshot: JSON.parse(row.snapshot) as ScanSnapshot,
		createdAt: row.created_at
	};
}

/** Constats qui n'ont pas encore fait l'objet d'une alerte dans les dernières 24 heures. */
async function unsentAlerts(auth: D1Like, siteId: string, findings: ScanFinding[], now: Date): Promise<ScanFinding[]> {
	const alertable = findings.filter((finding) => finding.level !== 'info');
	if (!alertable.length) return [];
	const since = new Date(now.getTime() - ALERT_COOLDOWN_HOURS * 3_600_000).toISOString();
	const rows = await auth
		.prepare("SELECT detail FROM security_events WHERE kind = 'alert_sent' AND site_id = ? AND created_at >= ?")
		.bind(siteId, since)
		.all<{ detail: string }>();
	const sent = new Set((rows.results ?? []).flatMap((row) => (JSON.parse(row.detail) as { keys?: string[] }).keys ?? []));
	return alertable.filter((finding) => !sent.has(finding.key));
}

export type AlertSender = (input: { to: string; locale: string | null; siteName: string; findings: ScanFinding[] }) => Promise<void>;

export async function runSecurityScan(input: {
	content: D1Like;
	auth: D1Like;
	sites: ScanSite[];
	source: 'schedule' | 'manual';
	includeAnonymous: boolean;
	sendAlert: AlertSender | null;
	/** Constats venus d'ailleurs (surveillance du domaine), ajoutés à ceux du site. */
	extraFindings?: Map<string, ScanFinding[]>;
	now?: Date;
}): Promise<Map<string, ScanFinding[]>> {
	const now = input.now ?? new Date();
	const results = new Map<string, ScanFinding[]>();
	for (const site of input.sites) {
		const previous = await latestScan(input.auth, site.id);
		const { findings: siteFindings, snapshot } = await scanSite({
			content: input.content,
			auth: input.auth,
			site,
			previous,
			includeAnonymous: input.includeAnonymous,
			now
		});
		const findings = [...siteFindings, ...(input.extraFindings?.get(site.id) ?? [])];
		await input.auth
			.prepare('INSERT INTO security_scans (id, site_id, source, findings, snapshot, created_at) VALUES (?, ?, ?, ?, ?, ?)')
			.bind(crypto.randomUUID(), site.id, input.source, JSON.stringify(findings), JSON.stringify(snapshot), now.toISOString())
			.run();
		results.set(site.id, findings);

		const toSend = input.sendAlert ? await unsentAlerts(input.auth, site.id, findings, now) : [];
		const owner = toSend.length ? (await usersById(input.auth, [site.user_id])).get(site.user_id) : undefined;
		if (input.sendAlert && owner && toSend.length) {
			await input.sendAlert({ to: owner.email, locale: owner.locale, siteName: site.name, findings: toSend });
			await recordSecurityEvent(input.auth, {
				kind: 'alert_sent',
				context: { ip: null, country: null, userAgent: null, path: '' },
				siteId: site.id,
				userId: owner.id,
				email: owner.email,
				detail: { keys: toSend.map((finding) => finding.key) },
				now
			});
		}
	}
	await purgeSecurityData(input.auth, now);
	return results;
}
