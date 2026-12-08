/**
 * LIGHTFRAME — Données de la présence d'un site : messages courts, onglets signalés sans salle
 * temps réel, et activité récente des assistants IA (tables de la migration 0050).
 *
 * Les comptes et les assistants vivent dans la base d'authentification, les sites et les pages
 * dans la base de contenu : les deux sont lues séparément, ce qui marche en mono-base comme en
 * bases distinctes.
 */
import type { D1Like } from '#lib/db/d1-adapter.js';
import { peerColor } from '#lib/collab/protocol.js';
import {
	ASSISTANT_VISIBLE_MS,
	FALLBACK_STALE_MS,
	MESSAGES_SHOWN,
	MESSAGE_KEEP_MS,
	type AssistantPresence,
	type PresencePerson,
	type SiteMessage
} from '#lib/collab/site-protocol.js';
import { listAssistantActivity, type BatchD1 } from '#lib/server/mcp/site-grants.js';

const UNNAMED_ASSISTANT = 'Assistant';
/** Sans salle temps réel : messages permis par compte et par site sur la fenêtre, comme la rafale de la salle. */
export const FALLBACK_SAY_LIMIT = { count: 6, windowMs: 30_000 } as const;
/** Onglets signalés par compte et par site : au-delà, un nouvel onglet n'est pas enregistré. */
export const MAX_TABS_PER_ACCOUNT = 20;

function placeholders(count: number): string {
	return Array.from({ length: count }, (_, index) => `?${index + 1}`).join(', ');
}

function parseMentions(raw: string): string[] {
	const value: unknown = JSON.parse(raw);
	if (!Array.isArray(value)) throw new Error('site_messages.mentions : liste attendue.');
	return value.filter((id): id is string => typeof id === 'string');
}

/** Derniers messages du site encore gardés, du plus ancien au plus récent. */
export async function recentMessages(db: D1Like, siteId: string, now = new Date()): Promise<SiteMessage[]> {
	const { results } = await db
		.prepare(
			`SELECT id, user_id, name, body, mentions, created_at FROM site_messages
			 WHERE site_id = ?1 AND created_at >= ?2 ORDER BY created_at DESC, id DESC LIMIT ?3`
		)
		.bind(siteId, new Date(now.getTime() - MESSAGE_KEEP_MS).toISOString(), MESSAGES_SHOWN)
		.all<{ id: string; user_id: string; name: string; body: string; mentions: string; created_at: string }>();
	return (results ?? [])
		.map((row) => ({ id: row.id, userId: row.user_id, name: row.name, body: row.body, mentions: parseMentions(row.mentions), at: row.created_at }))
		.reverse();
}

/** Enregistre un message, et efface au passage ceux qui ont dépassé leur durée de conservation. */
export async function saveMessage(db: BatchD1, siteId: string, message: SiteMessage): Promise<void> {
	await db.batch([
		db
			.prepare('INSERT INTO site_messages (id, site_id, user_id, name, body, mentions, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)')
			.bind(message.id, siteId, message.userId, message.name, message.body, JSON.stringify(message.mentions), message.at),
		db
			.prepare('DELETE FROM site_messages WHERE site_id = ?1 AND created_at < ?2')
			.bind(siteId, new Date(new Date(message.at).getTime() - MESSAGE_KEEP_MS).toISOString())
	]);
}

/** Le compte a-t-il déjà écrit trop de messages sur le site ces dernières secondes ? */
export async function messageRateLimited(db: D1Like, siteId: string, userId: string, now = new Date()): Promise<boolean> {
	const row = await db
		.prepare('SELECT COUNT(*) AS total FROM site_messages WHERE site_id = ?1 AND user_id = ?2 AND created_at >= ?3')
		.bind(siteId, userId, new Date(now.getTime() - FALLBACK_SAY_LIMIT.windowMs).toISOString())
		.first<{ total: number }>();
	return Number(row?.total ?? 0) >= FALLBACK_SAY_LIMIT.count;
}

/** Sans salle temps réel : un onglet se signale (ou se retire avec `leave`), puis lit qui est là. */
export async function signalPresence(
	db: BatchD1,
	siteId: string,
	tab: Omit<PresencePerson, 'color'> & { leave?: boolean },
	now = new Date()
): Promise<PresencePerson[]> {
	const write = tab.leave
		? db.prepare('DELETE FROM site_presence WHERE site_id = ?1 AND client_id = ?2 AND user_id = ?3').bind(siteId, tab.clientId, tab.userId)
		: db
				.prepare(
					`INSERT INTO site_presence (site_id, client_id, user_id, name, path, label, idle, seen_at)
					 SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8
					 WHERE (SELECT COUNT(*) FROM site_presence WHERE site_id = ?1 AND user_id = ?3 AND client_id <> ?2) < ?9
					 ON CONFLICT (site_id, client_id) DO UPDATE SET name = ?4, path = ?5, label = ?6, idle = ?7, seen_at = ?8
					 WHERE site_presence.user_id = ?3`
				)
				.bind(siteId, tab.clientId, tab.userId, tab.name, tab.path, tab.label, tab.idle ? 1 : 0, now.toISOString(), MAX_TABS_PER_ACCOUNT);
	const stale = new Date(now.getTime() - FALLBACK_STALE_MS).toISOString();
	await db.batch([write, db.prepare('DELETE FROM site_presence WHERE site_id = ?1 AND seen_at < ?2').bind(siteId, stale)]);
	const { results } = await db
		.prepare('SELECT client_id, user_id, name, path, label, idle FROM site_presence WHERE site_id = ?1 ORDER BY seen_at')
		.bind(siteId)
		.all<{ client_id: string; user_id: string; name: string; path: string; label: string; idle: number }>();
	return (results ?? []).map((row) => ({
		clientId: row.client_id,
		userId: row.user_id,
		name: row.name,
		color: peerColor(row.user_id),
		path: row.path,
		label: row.label,
		idle: row.idle === 1
	}));
}

/** Lecture seule des onglets récemment signalés en base (sans salle temps réel). */
export async function listActivePresence(db: D1Like, siteId: string, now = new Date()): Promise<PresencePerson[]> {
	const stale = new Date(now.getTime() - FALLBACK_STALE_MS).toISOString();
	const { results } = await db
		.prepare('SELECT client_id, user_id, name, path, label, idle FROM site_presence WHERE site_id = ?1 AND seen_at >= ?2 ORDER BY seen_at')
		.bind(siteId, stale)
		.all<{ client_id: string; user_id: string; name: string; path: string; label: string; idle: number }>();
	return (results ?? []).map((row) => ({
		clientId: row.client_id,
		userId: row.user_id,
		name: row.name,
		color: peerColor(row.user_id),
		path: row.path,
		label: row.label,
		idle: row.idle === 1
	}));
}

/** Assistants qui ont agi sur le site ces deux dernières minutes, avec leur nom, celui du compte et la page. */
export async function activeAssistants(dbs: { content: D1Like; auth: D1Like }, siteId: string, now = new Date()): Promise<AssistantPresence[]> {
	const rows = await listAssistantActivity(dbs.content, siteId, new Date(now.getTime() - ASSISTANT_VISIBLE_MS));
	if (rows.length === 0) return [];
	const userIds = [...new Set(rows.map((row) => row.userId))];
	const clientIds = [...new Set(rows.map((row) => row.clientId))];
	const pageIds = [...new Set(rows.flatMap((row) => (row.pageId ? [row.pageId] : [])))];
	const [users, clients, pages] = await Promise.all([
		dbs.auth.prepare(`SELECT id, name, email FROM user WHERE id IN (${placeholders(userIds.length)})`).bind(...userIds).all<{ id: string; name: string | null; email: string }>(),
		dbs.auth.prepare(`SELECT clientId, name FROM oauthClient WHERE clientId IN (${placeholders(clientIds.length)})`).bind(...clientIds).all<{ clientId: string; name: string | null }>(),
		pageIds.length
			? dbs.content
					.prepare(`SELECT id, title FROM pages WHERE site_id = ?1 AND id IN (${pageIds.map((_, index) => `?${index + 2}`).join(', ')})`)
					.bind(siteId, ...pageIds)
					.all<{ id: string; title: string }>()
			: Promise.resolve({ results: [] as Array<{ id: string; title: string }> })
	]);
	const owners = new Map((users.results ?? []).map((row) => [row.id, row.name?.trim() || row.email]));
	const names = new Map((clients.results ?? []).map((row) => [row.clientId, row.name?.trim() || UNNAMED_ASSISTANT]));
	const titles = new Map((pages.results ?? []).map((row) => [row.id, row.title]));
	return rows.map((row) => ({
		clientId: row.clientId,
		ownerId: row.userId,
		ownerName: owners.get(row.userId) ?? '',
		name: (names.get(row.clientId) ?? UNNAMED_ASSISTANT).slice(0, 60),
		action: row.action,
		pageId: row.pageId,
		pageTitle: row.pageId ? (titles.get(row.pageId) ?? null) : null,
		at: row.lastUsedAt
	}));
}
