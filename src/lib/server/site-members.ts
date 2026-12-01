/**
 * LIGHTFRAME — Membres d'un site et invitations (tables `site_members`, `site_invitations`).
 *
 * Les comptes (`user`, `session`) vivent dans la base d'authentification, les rôles dans
 * la base de contenu : les deux sont lues séparément, ce qui marche en mono-base comme en
 * bases distinctes. Règle unique : on ne gère que les rôles strictement inférieurs au sien,
 * et le propriétaire du site (`sites.user_id`) n'est jamais modifié ni retiré. Seul lui cède
 * sa place, à un administrateur du site (`transferOwnership`), et perd alors tout accès.
 */

import type { D1Like } from '#lib/db/d1-adapter.js';
import { m } from '#lib/paraglide/messages.js';
import type { Site } from '#lib/types/index.js';
import { revokeMemberSites } from './mcp/site-grants.js';
import { normalizeEmail } from './password-reset';
import { SITE_ROLES, canManageRole, type SiteRole } from '#lib/utils/site-roles.js';

export const INVITATION_DAYS = 7;

export class MemberError extends Error {}

export interface SiteMember {
	userId: string;
	name: string;
	email: string;
	role: SiteRole;
	joinedAt: string | null;
	lastActiveAt: string | null;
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

type SiteRef = Pick<Site, 'id' | 'user_id'>;

function isSiteRole(value: unknown): value is SiteRole {
	return typeof value === 'string' && (SITE_ROLES as readonly string[]).includes(value);
}

function placeholders(count: number): string {
	return Array.from({ length: count }, () => '?').join(', ');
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
	roles.set(site.user_id, { role: 'owner', joinedAt: roles.get(site.user_id)?.joinedAt ?? null });

	const ids = [...roles.keys()];
	const [users, sessions] = await Promise.all([
		dbs.auth
			.prepare(`SELECT id, name, email FROM user WHERE id IN (${placeholders(ids.length)})`)
			.bind(...ids)
			.all<{ id: string; name: string | null; email: string }>(),
		dbs.auth
			.prepare(`SELECT userId, MAX(updatedAt) AS lastActiveAt FROM session WHERE userId IN (${placeholders(ids.length)}) GROUP BY userId`)
			.bind(...ids)
			.all<{ userId: string; lastActiveAt: string }>()
	]);
	const lastActive = new Map((sessions.results ?? []).map((row) => [row.userId, row.lastActiveAt]));

	return (users.results ?? [])
		.map((user) => {
			const membership = roles.get(user.id)!;
			return {
				userId: user.id,
				name: user.name?.trim() || user.email,
				email: user.email,
				role: membership.role,
				joinedAt: membership.joinedAt,
				lastActiveAt: lastActive.get(user.id) ?? null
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
	if (!isSiteRole(raw) || !canManageRole(actor, raw)) throw new MemberError(m.member_err_role());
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

/** Nombre de lignes touchées, que la base soit D1 (`meta.changes`) ou SQLite (`changes`). */
function changesOf(result: unknown): number {
	const value = result as { meta?: { changes?: number }; changes?: number | bigint } | null;
	return Number(value?.meta?.changes ?? value?.changes ?? 0);
}

/**
 * Le propriétaire cède le site à un administrateur du site. Le nouveau propriétaire quitte la liste
 * des membres (il est `sites.user_id`) ; l'ancien n'a plus aucun rôle, ni ses assistants IA : il ne
 * revient que si le nouveau propriétaire l'invite. `confirmation` : le nom du site, retapé.
 */
export async function transferOwnership(
	db: MembersBatchDb,
	site: Pick<Site, 'id' | 'user_id' | 'name'>,
	actor: { userId: string; role: SiteRole },
	targetId: string,
	confirmation: unknown,
	now = new Date()
): Promise<void> {
	if (actor.role !== 'owner' || actor.userId !== site.user_id) throw new MemberError(m.member_err_forbidden());
	if (targetId === actor.userId) throw new MemberError(m.member_err_self());
	if ((await memberRole(db, site, targetId)) !== 'admin') throw new MemberError(m.member_err_transfer_admin());
	if (typeof confirmation !== 'string' || confirmation.trim() !== site.name.trim()) throw new MemberError(m.member_err_transfer_confirm());

	// Une seule transaction ; si le site a changé de mains entre-temps, rien ne bouge : les nettoyages
	// n'agissent que si le transfert vient d'avoir lieu.
	const transferred = 'EXISTS (SELECT 1 FROM sites WHERE id = ? AND user_id = ?)';
	// D1 rend un résultat par requête, dans l'ordre.
	const [moved] = (await db.batch([
		db.prepare('UPDATE sites SET user_id = ?, updated_at = ? WHERE id = ? AND user_id = ?').bind(targetId, now.toISOString(), site.id, actor.userId),
		db.prepare(`DELETE FROM site_members WHERE site_id = ? AND user_id IN (?, ?) AND ${transferred}`).bind(site.id, targetId, actor.userId, site.id, targetId),
		db.prepare(`DELETE FROM assistant_site_grants WHERE site_id = ? AND user_id = ? AND ${transferred}`).bind(site.id, actor.userId, site.id, targetId),
		db.prepare(`DELETE FROM mcp_autonomy WHERE site_id = ? AND user_id = ? AND ${transferred}`).bind(site.id, actor.userId, site.id, targetId)
	])) as unknown[];
	if (changesOf(moved) !== 1) throw new MemberError(m.member_err_forbidden());
}

function base64Url(bytes: Uint8Array): string {
	return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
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

	const token = base64Url(crypto.getRandomValues(new Uint8Array(32)));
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
