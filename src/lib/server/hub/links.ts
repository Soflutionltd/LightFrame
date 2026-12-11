/**
 * LIGHTFRAME — Agency Hub pairing codes, links, bearer verification & 30s single-use SSO tickets.
 *
 * Security invariants:
 * - Pairing codes & pull tokens are returned once in plaintext; only SHA-256 hashes are stored in D1.
 * - Optional push tokens (site -> Hub heartbeats) are encrypted with AES-GCM via BETTER_AUTH_SECRET.
 * - Every Hub link is bound to a specific `(site_id, user_id)` and checks that the user still holds
 *   at least the `admin` role on the site on every request and before every SSO ticket redemption.
 */

import type { D1Like } from '#lib/db/d1-adapter.js';
import { HUB_PULL_TOKEN_PREFIX, HUB_SSO_TICKET_PREFIX } from '#lib/hub/protocol.js';
import { decryptSecret, encryptSecret } from '#lib/server/backup/secret.js';
import { roleAtLeast, type SiteRole } from '#lib/utils/site-roles.js';

export const HUB_PAIR_TTL_MS = 10 * 60_000;
export const HUB_SSO_TTL_MS = 30_000;
export const HUB_PUSH_SECRET_PURPOSE = 'hub-push-token';
const LAST_SEEN_TOUCH_MS = 60_000;
const MAX_HUB_NAME_LENGTH = 80;
const BASE32_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export interface HubPairingCreated {
	id: string;
	code: string;
	expiresAt: string;
	allowSso: boolean;
}

export interface HubLinkRecord {
	id: string;
	siteId: string;
	userId: string;
	hubName: string;
	hubOrigin: string | null;
	allowSso: boolean;
	lastSeenAt: string | null;
	lastPushedAt: string | null;
	lastPushError: string | null;
	createdAt: string;
}

export interface HubLinkView extends HubLinkRecord {
	userEmail: string | null;
	userName: string | null;
	effectiveRole: SiteRole | null;
	canRevoke: boolean;
}

export interface AuthenticatedHubLink {
	link: HubLinkRecord;
	effectiveRole: 'admin' | 'owner';
}

function randomBytes(length: number): Uint8Array {
	const bytes = new Uint8Array(length);
	crypto.getRandomValues(bytes);
	return bytes;
}

function bytesToHex(bytes: Uint8Array): string {
	return [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

function changedRows(result: unknown): number {
	if (!result || typeof result !== 'object') return 0;
	const obj = result as { meta?: { changes?: unknown }; changes?: unknown };
	if (typeof obj.meta?.changes === 'number') return obj.meta.changes;
	if (typeof obj.changes === 'number') return obj.changes;
	return 0;
}

export async function hashHubSecret(plain: string): Promise<string> {
	const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(plain));
	return bytesToHex(new Uint8Array(digest));
}

/** Formats a 12-char Base32 pairing code as `LFH-XXXX-XXXX-XXXX`. */
function generatePairingCode(): string {
	const bytes = randomBytes(12);
	let raw = '';
	for (let i = 0; i < 12; i++) {
		raw += BASE32_ALPHABET[bytes[i] % BASE32_ALPHABET.length];
	}
	return `LFH-${raw.slice(0, 4)}-${raw.slice(4, 8)}-${raw.slice(8, 12)}`;
}

export function normalizePairingCode(input: string): string {
	const cleaned = input
		.trim()
		.toUpperCase()
		.replace(/^LFH-?/, '')
		.replace(/[^A-Z0-9]/g, '');
	if (cleaned.length !== 12) return '';
	return `LFH-${cleaned.slice(0, 4)}-${cleaned.slice(4, 8)}-${cleaned.slice(8, 12)}`;
}

export function sanitizeHubOrigin(raw: string | undefined | null): string | null {
	if (!raw || typeof raw !== 'string') return null;
	const trimmed = raw.trim();
	if (!trimmed) return null;
	try {
		const parsed = new URL(trimmed);
		if (parsed.protocol === 'https:') return parsed.origin;
		if (parsed.protocol === 'http:' && (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1')) {
			return parsed.origin;
		}
		return null;
	} catch {
		return null;
	}
}

export function extractHubBearer(request: Request): string | null {
	const auth = request.headers.get('authorization');
	if (!auth) return null;
	const match = /^Bearer\s+(\S+)$/i.exec(auth.trim());
	if (!match) return null;
	const token = match[1];
	return token.startsWith(HUB_PULL_TOKEN_PREFIX) ? token : null;
}

/** Resolves the current role of a user on a site directly from D1 (owner via sites.user_id or site_members). */
export async function resolveSiteRole(db: D1Like, siteId: string, userId: string): Promise<SiteRole | null> {
	const site = await db
		.prepare('SELECT user_id FROM sites WHERE id = ?1')
		.bind(siteId)
		.first<{ user_id: string }>();
	if (!site) return null;
	if (site.user_id === userId) return 'owner';
	const member = await db
		.prepare('SELECT role FROM site_members WHERE site_id = ?1 AND user_id = ?2')
		.bind(siteId, userId)
		.first<{ role: string }>();
	const role = member?.role;
	if (role === 'owner' || role === 'admin' || role === 'editor' || role === 'author') return role;
	return null;
}

export async function createHubPairing(
	db: D1Like,
	input: { siteId: string; userId: string; hubLabel?: string; allowSso?: boolean; now?: number }
): Promise<HubPairingCreated> {
	const now = input.now ?? Date.now();
	const id = crypto.randomUUID();
	const code = generatePairingCode();
	const codeHash = await hashHubSecret(code);
	const createdAt = new Date(now).toISOString();
	const expiresAt = new Date(now + HUB_PAIR_TTL_MS).toISOString();
	const allowSso = input.allowSso !== false;
	const hubLabel = (input.hubLabel ?? '').trim().slice(0, MAX_HUB_NAME_LENGTH);

	await db
		.prepare(
			`INSERT INTO hub_pairings (id, site_id, user_id, hub_label, allow_sso, code_hash, expires_at, created_at)
			 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)`
		)
		.bind(id, input.siteId, input.userId, hubLabel, allowSso ? 1 : 0, codeHash, expiresAt, createdAt)
		.run();

	return { id, code, expiresAt, allowSso };
}

export type HubExchangeResult =
	| {
			status: 'ok';
			link: HubLinkRecord;
			pullToken: string;
			effectiveRole: 'admin' | 'owner';
	  }
	| { status: 'invalid' | 'expired' | 'forbidden' };

export async function exchangeHubPairing(
	db: D1Like,
	input: {
		code: string;
		hubName: string;
		hubOrigin?: string | null;
		pushToken?: string | null;
		instanceSecret?: string | null;
		now?: number;
	}
): Promise<HubExchangeResult> {
	const normalized = normalizePairingCode(input.code);
	if (!normalized) return { status: 'invalid' };
	const codeHash = await hashHubSecret(normalized);
	const now = input.now ?? Date.now();
	const nowIso = new Date(now).toISOString();

	const row = await db
		.prepare(
			`SELECT id, site_id, user_id, hub_label, allow_sso, expires_at, used_at
			 FROM hub_pairings WHERE code_hash = ?1`
		)
		.bind(codeHash)
		.first<{
			id: string;
			site_id: string;
			user_id: string;
			hub_label: string;
			allow_sso: number;
			expires_at: string;
			used_at: string | null;
		}>();

	if (!row || row.used_at) return { status: 'invalid' };
	if (Date.parse(row.expires_at) <= now) return { status: 'expired' };

	// Atomic single-use claim to prevent race replays.
	const claimed = await db
		.prepare('UPDATE hub_pairings SET used_at = ?1 WHERE id = ?2 AND used_at IS NULL')
		.bind(nowIso, row.id)
		.run();
	if (changedRows(claimed) === 0) return { status: 'invalid' };

	const role = await resolveSiteRole(db, row.site_id, row.user_id);
	if (!role || !roleAtLeast(role, 'admin')) return { status: 'forbidden' };
	const effectiveRole: 'admin' | 'owner' = role === 'owner' ? 'owner' : 'admin';

	const linkId = crypto.randomUUID();
	const pullToken = `${HUB_PULL_TOKEN_PREFIX}${bytesToHex(randomBytes(32))}`;
	const tokenHash = await hashHubSecret(pullToken);
	const hubName = (input.hubName.trim() || row.hub_label || 'LightFrame Hub').slice(0, MAX_HUB_NAME_LENGTH);
	const hubOrigin = sanitizeHubOrigin(input.hubOrigin);

	let pushSecretEnc: string | null = null;
	if (input.pushToken && input.pushToken.trim().length >= 16 && input.instanceSecret && input.instanceSecret.length >= 32) {
		pushSecretEnc = await encryptSecret(input.pushToken.trim(), input.instanceSecret, HUB_PUSH_SECRET_PURPOSE);
	}

	await db
		.prepare(
			`INSERT INTO hub_links
			 (id, site_id, user_id, hub_name, hub_origin, token_hash, push_secret_enc, allow_sso, last_seen_at, created_at)
			 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?9)`
		)
		.bind(linkId, row.site_id, row.user_id, hubName, hubOrigin, tokenHash, pushSecretEnc, row.allow_sso ? 1 : 0, nowIso)
		.run();

	return {
		status: 'ok',
		pullToken,
		effectiveRole,
		link: {
			id: linkId,
			siteId: row.site_id,
			userId: row.user_id,
			hubName,
			hubOrigin,
			allowSso: row.allow_sso === 1,
			lastSeenAt: nowIso,
			lastPushedAt: null,
			lastPushError: null,
			createdAt: nowIso
		}
	};
}

export async function authenticateHubToken(
	db: D1Like,
	rawToken: string,
	now = Date.now()
): Promise<AuthenticatedHubLink | null> {
	if (!rawToken.startsWith(HUB_PULL_TOKEN_PREFIX)) return null;
	const tokenHash = await hashHubSecret(rawToken);
	const row = await db
		.prepare(
			`SELECT id, site_id, user_id, hub_name, hub_origin, allow_sso, last_seen_at, last_pushed_at, last_push_error, created_at
			 FROM hub_links WHERE token_hash = ?1 AND revoked_at IS NULL`
		)
		.bind(tokenHash)
		.first<{
			id: string;
			site_id: string;
			user_id: string;
			hub_name: string;
			hub_origin: string | null;
			allow_sso: number;
			last_seen_at: string | null;
			last_pushed_at: string | null;
			last_push_error: string | null;
			created_at: string;
		}>();
	if (!row) return null;

	const role = await resolveSiteRole(db, row.site_id, row.user_id);
	if (!role || !roleAtLeast(role, 'admin')) return null;

	const nowIso = new Date(now).toISOString();
	const lastSeenMs = row.last_seen_at ? Date.parse(row.last_seen_at) : 0;
	if (!lastSeenMs || now - lastSeenMs >= LAST_SEEN_TOUCH_MS) {
		await db.prepare('UPDATE hub_links SET last_seen_at = ?1 WHERE id = ?2').bind(nowIso, row.id).run();
	}

	return {
		effectiveRole: role === 'owner' ? 'owner' : 'admin',
		link: {
			id: row.id,
			siteId: row.site_id,
			userId: row.user_id,
			hubName: row.hub_name,
			hubOrigin: row.hub_origin,
			allowSso: row.allow_sso === 1,
			lastSeenAt: nowIso,
			lastPushedAt: row.last_pushed_at,
			lastPushError: row.last_push_error,
			createdAt: row.created_at
		}
	};
}

export async function listSiteHubLinks(
	contentDb: D1Like,
	authDb: D1Like,
	input: { siteId: string; viewerUserId: string; viewerRole: SiteRole }
): Promise<HubLinkView[]> {
	const isOwner = input.viewerRole === 'owner';
	const query = isOwner
		? contentDb
				.prepare(
					`SELECT id, site_id, user_id, hub_name, hub_origin, allow_sso, last_seen_at, last_pushed_at, last_push_error, created_at
					 FROM hub_links WHERE site_id = ?1 AND revoked_at IS NULL ORDER BY created_at DESC`
				)
				.bind(input.siteId)
		: contentDb
				.prepare(
					`SELECT id, site_id, user_id, hub_name, hub_origin, allow_sso, last_seen_at, last_pushed_at, last_push_error, created_at
					 FROM hub_links WHERE site_id = ?1 AND user_id = ?2 AND revoked_at IS NULL ORDER BY created_at DESC`
				)
				.bind(input.siteId, input.viewerUserId);

	const { results } = await query.all<{
		id: string;
		site_id: string;
		user_id: string;
		hub_name: string;
		hub_origin: string | null;
		allow_sso: number;
		last_seen_at: string | null;
		last_pushed_at: string | null;
		last_push_error: string | null;
		created_at: string;
	}>();

	const rows = results ?? [];
	const userMap = new Map<string, { email: string | null; name: string | null }>();
	for (const row of rows) {
		if (!userMap.has(row.user_id)) {
			const user = await authDb
				.prepare('SELECT email, name FROM user WHERE id = ?1')
				.bind(row.user_id)
				.first<{ email: string | null; name: string | null }>()
				.catch(() => null);
			userMap.set(row.user_id, { email: user?.email ?? null, name: user?.name ?? null });
		}
	}

	const views: HubLinkView[] = [];
	for (const row of rows) {
		const effectiveRole = await resolveSiteRole(contentDb, row.site_id, row.user_id);
		const user = userMap.get(row.user_id);
		views.push({
			id: row.id,
			siteId: row.site_id,
			userId: row.user_id,
			hubName: row.hub_name,
			hubOrigin: row.hub_origin,
			allowSso: row.allow_sso === 1,
			lastSeenAt: row.last_seen_at,
			lastPushedAt: row.last_pushed_at,
			lastPushError: row.last_push_error,
			createdAt: row.created_at,
			userEmail: user?.email ?? null,
			userName: user?.name ?? null,
			effectiveRole,
			canRevoke: isOwner || row.user_id === input.viewerUserId
		});
	}
	return views;
}

export async function revokeHubLink(
	db: D1Like,
	input: { linkId: string; siteId: string; actorUserId: string; actorRole: SiteRole; now?: number }
): Promise<'revoked' | 'not_found' | 'forbidden'> {
	const existing = await db
		.prepare('SELECT id, user_id FROM hub_links WHERE id = ?1 AND site_id = ?2 AND revoked_at IS NULL')
		.bind(input.linkId, input.siteId)
		.first<{ id: string; user_id: string }>();
	if (!existing) return 'not_found';
	if (input.actorRole !== 'owner' && existing.user_id !== input.actorUserId) return 'forbidden';

	const nowIso = new Date(input.now ?? Date.now()).toISOString();
	await db
		.prepare('UPDATE hub_links SET revoked_at = ?1, push_secret_enc = NULL WHERE id = ?2')
		.bind(nowIso, existing.id)
		.run();
	return 'revoked';
}

export async function updateHubLinkSso(
	db: D1Like,
	input: { linkId: string; siteId: string; actorUserId: string; actorRole: SiteRole; allowSso: boolean }
): Promise<'updated' | 'not_found' | 'forbidden'> {
	const existing = await db
		.prepare('SELECT id, user_id FROM hub_links WHERE id = ?1 AND site_id = ?2 AND revoked_at IS NULL')
		.bind(input.linkId, input.siteId)
		.first<{ id: string; user_id: string }>();
	if (!existing) return 'not_found';
	if (input.actorRole !== 'owner' && existing.user_id !== input.actorUserId) return 'forbidden';

	await db
		.prepare('UPDATE hub_links SET allow_sso = ?1 WHERE id = ?2')
		.bind(input.allowSso ? 1 : 0, existing.id)
		.run();
	return 'updated';
}

export async function createHubSsoTicket(
	db: D1Like,
	input: { link: HubLinkRecord; now?: number }
): Promise<{ ticket: string; expiresAt: string } | null> {
	if (!input.link.allowSso) return null;
	const now = input.now ?? Date.now();
	const id = crypto.randomUUID();
	const ticket = `${HUB_SSO_TICKET_PREFIX}${bytesToHex(randomBytes(24))}`;
	const ticketHash = await hashHubSecret(ticket);
	const createdAt = new Date(now).toISOString();
	const expiresAt = new Date(now + HUB_SSO_TTL_MS).toISOString();

	await db
		.prepare(
			`INSERT INTO hub_sso_tickets (id, link_id, site_id, user_id, ticket_hash, expires_at, created_at)
			 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)`
		)
		.bind(id, input.link.id, input.link.siteId, input.link.userId, ticketHash, expiresAt, createdAt)
		.run();

	return { ticket, expiresAt };
}

export async function redeemHubSsoTicket(
	db: D1Like,
	rawTicket: string,
	now = Date.now()
): Promise<{ userId: string; siteId: string; linkId: string; hubName: string; role: 'admin' | 'owner' } | null> {
	if (!rawTicket.startsWith(HUB_SSO_TICKET_PREFIX)) return null;
	const ticketHash = await hashHubSecret(rawTicket);
	const nowIso = new Date(now).toISOString();

	const row = await db
		.prepare(
			`SELECT t.id, t.link_id, t.site_id, t.user_id, t.expires_at, t.used_at,
			        l.hub_name, l.allow_sso, l.revoked_at
			 FROM hub_sso_tickets t
			 INNER JOIN hub_links l ON l.id = t.link_id
			 WHERE t.ticket_hash = ?1`
		)
		.bind(ticketHash)
		.first<{
			id: string;
			link_id: string;
			site_id: string;
			user_id: string;
			expires_at: string;
			used_at: string | null;
			hub_name: string;
			allow_sso: number;
			revoked_at: string | null;
		}>();

	if (!row || row.used_at || row.revoked_at || row.allow_sso !== 1) return null;
	if (Date.parse(row.expires_at) <= now) return null;

	// Atomic single-use consumption.
	const claimed = await db
		.prepare('UPDATE hub_sso_tickets SET used_at = ?1 WHERE id = ?2 AND used_at IS NULL')
		.bind(nowIso, row.id)
		.run();
	if (changedRows(claimed) === 0) return null;

	const role = await resolveSiteRole(db, row.site_id, row.user_id);
	if (!role || !roleAtLeast(role, 'admin')) return null;

	return {
		userId: row.user_id,
		siteId: row.site_id,
		linkId: row.link_id,
		hubName: row.hub_name,
		role: role === 'owner' ? 'owner' : 'admin'
	};
}

/** Lists active links with a configured Hub origin for scheduled push heartbeats. */
export async function listPushableHubLinks(
	db: D1Like,
	instanceSecret: string
): Promise<Array<HubLinkRecord & { pushToken: string | null }>> {
	const { results } = await db
		.prepare(
			`SELECT id, site_id, user_id, hub_name, hub_origin, push_secret_enc, allow_sso,
			        last_seen_at, last_pushed_at, last_push_error, created_at
			 FROM hub_links
			 WHERE revoked_at IS NULL AND hub_origin IS NOT NULL AND push_secret_enc IS NOT NULL`
		)
		.all<{
			id: string;
			site_id: string;
			user_id: string;
			hub_name: string;
			hub_origin: string;
			push_secret_enc: string;
			allow_sso: number;
			last_seen_at: string | null;
			last_pushed_at: string | null;
			last_push_error: string | null;
			created_at: string;
		}>();

	const out: Array<HubLinkRecord & { pushToken: string | null }> = [];
	for (const row of results ?? []) {
		let pushToken: string | null = null;
		try {
			if (instanceSecret.length >= 32) {
				pushToken = await decryptSecret(row.push_secret_enc, instanceSecret, HUB_PUSH_SECRET_PURPOSE);
			}
		} catch {
			pushToken = null;
		}
		out.push({
			id: row.id,
			siteId: row.site_id,
			userId: row.user_id,
			hubName: row.hub_name,
			hubOrigin: row.hub_origin,
			allowSso: row.allow_sso === 1,
			lastSeenAt: row.last_seen_at,
			lastPushedAt: row.last_pushed_at,
			lastPushError: row.last_push_error,
			createdAt: row.created_at,
			pushToken
		});
	}
	return out;
}

export async function recordHubPushResult(
	db: D1Like,
	linkId: string,
	errorMessage: string | null,
	now = Date.now()
): Promise<void> {
	const nowIso = new Date(now).toISOString();
	await db
		.prepare('UPDATE hub_links SET last_pushed_at = ?1, last_push_error = ?2 WHERE id = ?3')
		.bind(nowIso, errorMessage ? errorMessage.slice(0, 300) : null, linkId)
		.run();
}

/**
 * Exact HMAC-SHA256 cookie value signature used by Better Auth / better-call (`${token}.${base64}`).
 */
export async function signBetterAuthCookieValue(value: string, secret: string): Promise<string> {
	const enc = new TextEncoder();
	const key = await crypto.subtle.importKey(
		'raw',
		enc.encode(secret),
		{ name: 'HMAC', hash: 'SHA-256' },
		false,
		['sign']
	);
	const sig = await crypto.subtle.sign('HMAC', key, enc.encode(value));
	const base64 = btoa(String.fromCharCode(...new Uint8Array(sig)));
	return `${value}.${base64}`;
}
