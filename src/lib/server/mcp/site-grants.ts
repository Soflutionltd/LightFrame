/**
 * LIGHTFRAME — Sites ouverts à un assistant IA connecté (table `assistant_site_grants`).
 *
 * L'accord OAuth relie un assistant à un compte ; il n'ouvre aucun site. Chaque site s'ouvre à
 * part, par une personne connectée à l'administration. Ainsi un seul connecteur sert plusieurs
 * sites, et chacun se ferme sans toucher aux autres.
 */
import { changedRows, type D1Like } from '#lib/db/d1-adapter.js';
import type { AssistantAction } from '#lib/collab/site-protocol.js';

/** Base D1 qui écrit plusieurs lignes d'un coup, toutes ou aucune. */
export type BatchD1 = D1Like & { batch(statements: unknown[]): Promise<unknown> };

/** Qui agit au nom d'un compte : l'assistant identifié par son `client_id` OAuth. */
export interface AssistantRef {
	userId: string;
	clientId: string;
}

export interface SiteGrant extends AssistantRef {
	siteId: string;
	grantedAt: string;
	/** Dernière action de l'assistant sur ce site, ou null s'il n'y a encore rien fait. */
	lastUsedAt: string | null;
}

interface GrantRow {
	site_id: string;
	user_id: string;
	client_id: string;
	granted_at: string;
	last_used_at: string | null;
}

const toGrant = (row: GrantRow): SiteGrant => ({
	siteId: row.site_id,
	userId: row.user_id,
	clientId: row.client_id,
	grantedAt: row.granted_at,
	lastUsedAt: row.last_used_at
});

export async function hasSiteGrant(db: D1Like, assistant: AssistantRef, siteId: string): Promise<boolean> {
	const row = await db
		.prepare('SELECT 1 AS found FROM assistant_site_grants WHERE site_id = ?1 AND user_id = ?2 AND client_id = ?3')
		.bind(siteId, assistant.userId, assistant.clientId)
		.first<{ found: number }>();
	return row !== null;
}

/** Sites ouverts à cet assistant. */
export async function listGrantedSiteIds(db: D1Like, assistant: AssistantRef): Promise<string[]> {
	const { results } = await db
		.prepare('SELECT site_id FROM assistant_site_grants WHERE user_id = ?1 AND client_id = ?2')
		.bind(assistant.userId, assistant.clientId)
		.all<{ site_id: string }>();
	return (results ?? []).map((row) => row.site_id);
}

/** Assistants qui ont accès à ce site, tous comptes confondus, du plus récent au plus ancien. */
export async function listSiteGrants(db: D1Like, siteId: string): Promise<SiteGrant[]> {
	const { results } = await db
		.prepare('SELECT site_id, user_id, client_id, granted_at, last_used_at FROM assistant_site_grants WHERE site_id = ?1 ORDER BY granted_at DESC')
		.bind(siteId)
		.all<GrantRow>();
	return (results ?? []).map(toGrant);
}

/** Ouvre un site à un assistant. `grantedBy` : le compte connecté à l'administration qui l'a décidé. */
export async function grantSite(db: D1Like, assistant: AssistantRef, siteId: string, grantedBy: string, now = new Date()): Promise<void> {
	await db
		.prepare(
			`INSERT INTO assistant_site_grants (site_id, user_id, client_id, granted_at, granted_by) VALUES (?1, ?2, ?3, ?4, ?5)
			 ON CONFLICT (site_id, user_id, client_id) DO NOTHING`
		)
		.bind(siteId, assistant.userId, assistant.clientId, now.toISOString(), grantedBy)
		.run();
}

export async function revokeSite(db: D1Like, assistant: AssistantRef, siteId: string): Promise<void> {
	await db
		.prepare('DELETE FROM assistant_site_grants WHERE site_id = ?1 AND user_id = ?2 AND client_id = ?3')
		.bind(siteId, assistant.userId, assistant.clientId)
		.run();
}

/**
 * Remplace les sites ouverts à cet assistant par `siteIds` (choix fait à l'accord OAuth). Les sites
 * hors de `allowedSiteIds`, ceux où le compte a un rôle, sont ignorés.
 */
export async function setGrantedSites(
	db: BatchD1,
	assistant: AssistantRef,
	siteIds: readonly string[],
	allowedSiteIds: readonly string[],
	now = new Date()
): Promise<void> {
	const allowed = new Set(allowedSiteIds);
	const chosen = [...new Set(siteIds)].filter((siteId) => allowed.has(siteId));
	const at = now.toISOString();
	await db.batch([
		db.prepare('DELETE FROM assistant_site_grants WHERE user_id = ?1 AND client_id = ?2').bind(assistant.userId, assistant.clientId),
		...chosen.map((siteId) =>
			db
				.prepare('INSERT INTO assistant_site_grants (site_id, user_id, client_id, granted_at, granted_by) VALUES (?1, ?2, ?3, ?4, ?2)')
				.bind(siteId, assistant.userId, assistant.clientId, at)
		)
	]);
}

/** L'assistant est déconnecté du compte : plus aucun site ne lui reste ouvert. */
export async function revokeAllSites(db: D1Like, assistant: AssistantRef): Promise<string[]> {
	const { results } = await db
		.prepare('DELETE FROM assistant_site_grants WHERE user_id = ?1 AND client_id = ?2 RETURNING site_id')
		.bind(assistant.userId, assistant.clientId)
		.all<{ site_id: string }>();
	return (results ?? []).map((grant) => grant.site_id);
}

/** Le compte n'a plus de rôle sur ce site : ses assistants le perdent aussi. */
export async function revokeMemberSites(db: D1Like, siteId: string, userId: string): Promise<void> {
	await db.prepare('DELETE FROM assistant_site_grants WHERE site_id = ?1 AND user_id = ?2').bind(siteId, userId).run();
}

export type { AssistantAction };

/** Une même action sur la même page n'est réécrite qu'après ce délai : une ligne par minute au plus. */
export const ACTIVITY_REFRESH_MS = 60_000;

/**
 * Note la dernière activité d'un assistant sur un site. `true` quand la ligne a changé (nouvelle
 * action, autre page, ou première écriture depuis une minute) : la présence est alors à prévenir.
 */
export async function noteAssistantActivity(
	db: D1Like,
	assistant: AssistantRef,
	siteId: string,
	activity: { action: AssistantAction; pageId: string | null },
	now = new Date()
): Promise<boolean> {
	const result = await db
		.prepare(
			`UPDATE assistant_site_grants SET last_used_at = ?4, last_action = ?5, last_page_id = ?6
			 WHERE site_id = ?1 AND user_id = ?2 AND client_id = ?3
			   AND (last_used_at IS NULL OR last_used_at < ?7 OR last_action IS NOT ?5 OR last_page_id IS NOT ?6)`
		)
		.bind(siteId, assistant.userId, assistant.clientId, now.toISOString(), activity.action, activity.pageId, new Date(now.getTime() - ACTIVITY_REFRESH_MS).toISOString())
		.run();
	return changedRows(result) > 0;
}

export interface AssistantActivityRow extends AssistantRef {
	lastUsedAt: string;
	action: AssistantAction;
	pageId: string | null;
}

const isAction = (value: unknown): value is AssistantAction => value === 'read' || value === 'edit' || value === 'publish';

/** Assistants qui ont agi sur ce site depuis `since`, le plus récent d'abord. */
export async function listAssistantActivity(db: D1Like, siteId: string, since: Date): Promise<AssistantActivityRow[]> {
	const { results } = await db
		.prepare(
			`SELECT user_id, client_id, last_used_at, last_action, last_page_id FROM assistant_site_grants
			 WHERE site_id = ?1 AND last_used_at >= ?2 ORDER BY last_used_at DESC`
		)
		.bind(siteId, since.toISOString())
		.all<{ user_id: string; client_id: string; last_used_at: string; last_action: string | null; last_page_id: string | null }>();
	return (results ?? []).flatMap((row) => {
		const action = row.last_action;
		return isAction(action) ? [{ userId: row.user_id, clientId: row.client_id, lastUsedAt: row.last_used_at, action, pageId: row.last_page_id }] : [];
	});
}
