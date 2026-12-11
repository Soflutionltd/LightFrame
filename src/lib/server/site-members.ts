/**
 * LIGHTFRAME — Membres d'un site et invitations (tables `site_members`, `site_invitations`).
 *
 * Les comptes (`user`, `session`) vivent dans la base d'authentification, les rôles dans
 * la base de contenu : les deux sont lues séparément, ce qui marche en mono-base comme en
 * bases distinctes. Règle unique : on ne gère que les rôles strictement inférieurs au sien,
 * et le super administrateur du site (`sites.user_id`) n'est jamais modifié ni retiré : il ne
 * change que par la procédure vérifiée de super-admin-transfer.ts.
 */

import type { D1Like } from '#lib/db/d1-adapter.js';
import { m } from '#lib/paraglide/messages.js';
import type { Site } from '#lib/types/index.js';
import { revokeMemberSites } from './mcp/site-grants.js';
import {
	AUTHENTICATED_SECURITY_EVENT_KINDS,
	resolveLatestActivity
} from './member-activity.js';
import { normalizeEmail } from './password-reset';
import type { MemberActivityKind } from '#lib/utils/member-activity.js';
import { SITE_ROLES, canAssignRole, canManageRole, type SiteRole } from '#lib/utils/site-roles.js';

export const INVITATION_DAYS = 7;

export class MemberError extends Error {}

export interface SiteMember {
	userId: string;
	name: string;
	username: string | null;
	email: string;
	role: SiteRole;
	joinedAt: string | null;
	lastActiveAt: string | null;
	lastActivityKind: MemberActivityKind | null;
	twoFactor: boolean;
}

export interface PendingInvitation {
	id: string;
	email: string;
	role: SiteRole;
	createdAt: string;
	expiresAt: string;
}

export interface Databases {
	content: D1Like;
	auth: D1Like;
}

type SiteRef = Pick<Site, 'id' | 'user_id' | 'created_at'>;

function isSiteRole(value: unknown): value is SiteRole {
	return typeof value === 'string' && (SITE_ROLES as readonly string[]).includes(value);
}

function placeholders(count: number): string {
	return Array.from({ length: count }, () => '?').join(', ');
}

/**
 * Depuis quand le propriétaire l'est : le dernier transfert de propriété abouti sur ce site,
 * sinon la création du site (le propriétaire n'a pas de ligne dans site_members).
 */
async function ownerSince(db: D1Like, site: SiteRef): Promise<string> {
	const transfer = await db
		.prepare("SELECT closed_at FROM super_admin_transfers WHERE site_id = ? AND status = 'done' AND closed_at IS NOT NULL ORDER BY closed_at DESC LIMIT 1")
		.bind(site.id)
		.first<{ closed_at: string }>();
	return transfer?.closed_at ?? site.created_at;
}

export async function listSiteMembers(dbs: Databases, site: SiteRef): Promise<SiteMember[]> {
	const { results } = await dbs.content
		.prepare('SELECT user_id, role, created_at FROM site_members WHERE site_id = ?')
		.bind(site.id)
		.all<{ user_id: string; role: string; created_at: string }>();
	const roles = new Map<string, { role: SiteRole; joinedAt: string | null }>();
	for (const row of results ?? []) {
		if (isSiteRole(row.role)) roles.set(row.user_id, { role: row.role, joinedAt: row.created_at });
	}
	roles.set(site.user_id, { role: 'owner', joinedAt: await ownerSince(dbs.content, site) });

	const ids = [...roles.keys()];
	type UserAccountRow = {
		id: string;
		name: string | null;
		username?: string | null;
		displayUsername?: string | null;
		email: string;
		twoFactorEnabled: number | null;
		last_active_at?: string | null;
		last_activity_kind?: string | null;
	};
	const loadUsers = async (): Promise<UserAccountRow[]> => {
		const queries = [
			`SELECT id, name, username, displayUsername, email, twoFactorEnabled, last_active_at, last_activity_kind FROM user WHERE id IN (${placeholders(ids.length)})`,
			`SELECT id, name, email, twoFactorEnabled, last_active_at, last_activity_kind FROM user WHERE id IN (${placeholders(ids.length)})`,
			`SELECT id, name, email, twoFactorEnabled FROM user WHERE id IN (${placeholders(ids.length)})`
		];
		for (let i = 0; i < queries.length; i += 1) {
			try {
				const res = await dbs.auth.prepare(queries[i]).bind(...ids).all<UserAccountRow>();
				return res.results ?? [];
			} catch (err) {
				if (i === queries.length - 1) throw err;
			}
		}
		return [];
	};
	const loadSecurityActivity = async (): Promise<Map<string, { createdAt: string; kind: string }>> => {
		try {
			const eventPlaceholders = placeholders(AUTHENTICATED_SECURITY_EVENT_KINDS.length);
			const res = await dbs.auth
				.prepare(
					`SELECT user_id, kind, created_at FROM security_events
					 WHERE user_id IN (${placeholders(ids.length)})
					   AND kind IN (${eventPlaceholders})
					 ORDER BY created_at DESC`
				)
				.bind(...ids, ...AUTHENTICATED_SECURITY_EVENT_KINDS)
				.all<{ user_id: string; kind: string; created_at: string }>();
			const map = new Map<string, { createdAt: string; kind: string }>();
			for (const row of res.results ?? []) {
				if (!map.has(row.user_id)) map.set(row.user_id, { createdAt: row.created_at, kind: row.kind });
			}
			return map;
		} catch {
			// Table `security_events` absente dans certains environnements de test isolés.
			return new Map();
		}
	};
	const [userRows, sessions, securityActivity] = await Promise.all([
		loadUsers(),
		dbs.auth
			.prepare(`SELECT userId, MAX(updatedAt) AS lastActiveAt FROM session WHERE userId IN (${placeholders(ids.length)}) GROUP BY userId`)
			.bind(...ids)
			.all<{ userId: string; lastActiveAt: string }>(),
		loadSecurityActivity()
	]);
	const lastSession = new Map((sessions.results ?? []).map((row) => [row.userId, row.lastActiveAt]));

	return userRows
		.map((user) => {
			const membership = roles.get(user.id)!;
			const sec = securityActivity.get(user.id);
			const activity = resolveLatestActivity({
				storedAt: user.last_active_at,
				storedKind: user.last_activity_kind,
				sessionAt: lastSession.get(user.id),
				securityEventAt: sec?.createdAt,
				securityEventKind: sec?.kind
			});
			return {
				userId: user.id,
				name: user.name?.trim() || user.email,
				username: user.displayUsername?.trim() || user.username?.trim() || null,
				email: user.email,
				role: membership.role,
				joinedAt: membership.joinedAt,
				lastActiveAt: activity.lastActiveAt,
				lastActivityKind: activity.lastActivityKind,
				twoFactor: user.twoFactorEnabled === 1
			};
		})
		.sort((a, b) => SITE_ROLES.indexOf(b.role) - SITE_ROLES.indexOf(a.role) || a.name.localeCompare(b.name, 'fr'));
}

export async function listPendingInvitations(db: D1Like, siteId: string, now = new Date()): Promise<PendingInvitation[]> {
	const { results } = await db
		.prepare(
			`SELECT id, email, role, created_at, expires_at FROM site_invitations
			 WHERE site_id = ? AND accepted_at IS NULL AND expires_at > ? ORDER BY created_at DESC`
		)
		.bind(siteId, now.toISOString())
		.all<{ id: string; email: string; role: string; created_at: string; expires_at: string }>();
	return (results ?? [])
		.filter((row) => isSiteRole(row.role))
		.map((row) => ({
			id: row.id,
			email: row.email,
			role: row.role as SiteRole,
			createdAt: row.created_at,
			expiresAt: row.expires_at
		}));
}

async function memberRole(db: D1Like, site: SiteRef, userId: string): Promise<SiteRole | null> {
	if (userId === site.user_id) return 'owner';
	const row = await db
		.prepare('SELECT role FROM site_members WHERE site_id = ? AND user_id = ?')
		.bind(site.id, userId)
		.first<{ role: string }>();
	return isSiteRole(row?.role) ? row.role : null;
}

async function requireManageable(db: D1Like, site: SiteRef, actor: { userId: string; role: SiteRole }, targetId: string) {
	if (targetId === actor.userId) throw new MemberError(m.member_err_self());
	const current = await memberRole(db, site, targetId);
	if (!current) throw new MemberError(m.member_err_not_member());
	if (!canManageRole(actor.role, current)) {
		throw new MemberError(m.member_err_forbidden());
	}
}

function parseRole(actor: SiteRole, raw: unknown): SiteRole {
	if (!isSiteRole(raw) || !canAssignRole(actor, raw)) throw new MemberError(m.member_err_role());
	return raw;
}

export async function changeMemberRole(
	db: D1Like,
	site: SiteRef,
	actor: { userId: string; role: SiteRole },
	targetId: string,
	rawRole: unknown
): Promise<void> {
	const role = parseRole(actor.role, rawRole);
	await requireManageable(db, site, actor, targetId);
	await db
		.prepare('UPDATE site_members SET role = ?, updated_at = ? WHERE site_id = ? AND user_id = ?')
		.bind(role, new Date().toISOString(), site.id, targetId)
		.run();
}

export async function removeMember(db: D1Like, site: SiteRef, actor: { userId: string; role: SiteRole }, targetId: string): Promise<void> {
	await requireManageable(db, site, actor, targetId);
	await db.prepare('DELETE FROM site_members WHERE site_id = ? AND user_id = ?').bind(site.id, targetId).run();
	// Sans rôle sur le site, ses assistants IA n'y ont plus accès non plus.
	await revokeMemberSites(db, site.id, targetId);
}

/** Base D1 qui écrit plusieurs lignes d'un coup, toutes ou aucune. */
export type MembersBatchDb = D1Like & { batch(statements: unknown[]): Promise<unknown> };

function base64Url(bytes: Uint8Array): string {
	return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** Jeton à usage unique de 43 caractères (32 octets aléatoires), pour un lien envoyé par e-mail. */
export function randomToken(): string {
	return base64Url(crypto.getRandomValues(new Uint8Array(32)));
}

export async function hashInvitationToken(token: string): Promise<string> {
	const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token));
	return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

export type InviteOutcome = { kind: 'added'; email: string } | { kind: 'invited'; email: string; token: string };

/**
 * Compte existant : il devient membre tout de suite. Sinon : invitation à usage unique,
 * qui remplace une invitation encore en attente pour la même adresse.
 */
export async function inviteMember(
	dbs: Databases,
	site: SiteRef,
	actor: { userId: string; role: SiteRole },
	rawEmail: unknown,
	rawRole: unknown,
	now = new Date()
): Promise<InviteOutcome> {
	const email = normalizeEmail(rawEmail);
	if (!email) throw new MemberError(m.member_err_email());
	const role = parseRole(actor.role, rawRole);

	const user = await dbs.auth.prepare('SELECT id FROM user WHERE lower(email) = ?').bind(email).first<{ id: string }>();
	if (user) {
		if (await memberRole(dbs.content, site, user.id)) throw new MemberError(m.member_err_already());
		await dbs.content
			.prepare('INSERT INTO site_members (id, site_id, user_id, role) VALUES (?, ?, ?, ?)')
			.bind(crypto.randomUUID(), site.id, user.id, role)
			.run();
		return { kind: 'added', email };
	}

	const token = randomToken();
	const expiresAt = new Date(now.getTime() + INVITATION_DAYS * 86_400_000).toISOString();
	await dbs.content
		.prepare('DELETE FROM site_invitations WHERE site_id = ? AND email = ? AND accepted_at IS NULL')
		.bind(site.id, email)
		.run();
	await dbs.content
		.prepare(
			`INSERT INTO site_invitations (id, site_id, email, role, token_hash, invited_by, created_at, expires_at)
			 VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
		)
		.bind(crypto.randomUUID(), site.id, email, role, await hashInvitationToken(token), actor.userId, now.toISOString(), expiresAt)
		.run();
	return { kind: 'invited', email, token };
}

export async function cancelInvitation(db: D1Like, siteId: string, invitationId: string): Promise<void> {
	await db
		.prepare('DELETE FROM site_invitations WHERE id = ? AND site_id = ? AND accepted_at IS NULL')
		.bind(invitationId, siteId)
		.run();
}

export interface ValidInvitation {
	id: string;
	siteId: string;
	email: string;
	role: SiteRole;
}

/** Invitation encore valable pour ce jeton, sinon `null` (inconnue, expirée ou déjà utilisée). */
export async function findInvitation(db: D1Like, token: string, now = new Date()): Promise<ValidInvitation | null> {
	if (!/^[A-Za-z0-9_-]{43}$/.test(token)) return null;
	const row = await db
		.prepare(
			`SELECT id, site_id, email, role FROM site_invitations
			 WHERE token_hash = ? AND accepted_at IS NULL AND expires_at > ?`
		)
		.bind(await hashInvitationToken(token), now.toISOString())
		.first<{ id: string; site_id: string; email: string; role: string }>();
	if (!row || !isSiteRole(row.role)) return null;
	return { id: row.id, siteId: row.site_id, email: row.email, role: row.role };
}

/** Le compte rejoint le site avec le rôle prévu ; l'invitation ne resservira pas. */
export async function acceptInvitation(db: D1Like, invitation: ValidInvitation, userId: string, now = new Date()): Promise<void> {
	const marked = (await db
		.prepare('UPDATE site_invitations SET accepted_at = ? WHERE id = ? AND accepted_at IS NULL')
		.bind(now.toISOString(), invitation.id)
		.run()) as { meta?: { changes?: number }; changes?: number | bigint };
	const changes = Number(marked.meta?.changes ?? marked.changes ?? 0);
	if (changes !== 1) throw new MemberError(m.member_err_used());
	await db
		.prepare('INSERT OR IGNORE INTO site_members (id, site_id, user_id, role) VALUES (?, ?, ?, ?)')
		.bind(crypto.randomUUID(), invitation.siteId, userId, invitation.role)
		.run();
}
