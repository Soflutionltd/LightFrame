/**
 * LIGHTFRAME — Accord de la personne avant qu'un assistant IA mette quelque chose en ligne.
 *
 * L'assistant lit du contenu écrit par d'autres, et peut être réglé pour appeler les outils sans
 * rien demander : un accord qu'il se transmettrait à lui-même ne prouverait rien. La demande est
 * donc gardée ici, et seule la personne, connectée à l'administration, peut l'accepter. Elle vaut
 * trente minutes, pour un compte, un outil et exactement le contenu résumé, et ne sert qu'une fois.
 *
 * La personne peut aussi choisir de laisser faire son assistant sur un site, pour une durée ou sans
 * limite (voir `getAutonomy`) : c'est son choix, fait avec sa session, jamais celui de l'assistant.
 */
import type { D1Like } from '#lib/db/d1-adapter.js';
import type { ApprovalDetails } from '#lib/utils/mcp-approval.js';

/** Nombre de lignes touchées, que la base soit D1 (`meta.changes`) ou SQLite (`changes`). */
function changesOf(result: unknown): number {
	const value = result as { meta?: { changes?: number }; changes?: number | bigint } | null;
	return Number(value?.meta?.changes ?? value?.changes ?? 0);
}

const LIFETIME_MS = 30 * 60 * 1000;
/** Au-delà, l'assistant doit attendre que la personne ait traité ses demandes. */
export const MAX_PENDING_APPROVALS = 20;

export type ApprovalStatus = 'pending' | 'approved' | 'denied' | 'used';

export interface McpApproval {
	id: string;
	userId: string;
	siteId: string;
	tool: string;
	/** Résumé rendu à l'assistant. */
	summary: string;
	/** Ce que la personne lit avant d'accepter, écrit par le serveur et jamais par l'assistant. */
	details: ApprovalDetails;
	status: ApprovalStatus;
	createdAt: string;
	expiresAt: string;
}

interface ApprovalRow {
	id: string;
	user_id: string;
	site_id: string;
	tool: string;
	request_hash: string;
	summary: string;
	details: string;
	status: ApprovalStatus;
	created_at: string;
	expires_at: string;
}

const toApproval = (row: ApprovalRow): McpApproval => ({
	id: row.id,
	userId: row.user_id,
	siteId: row.site_id,
	tool: row.tool,
	summary: row.summary,
	details: JSON.parse(row.details) as ApprovalDetails,
	status: row.status,
	createdAt: row.created_at,
	expiresAt: row.expires_at
});

/** Empreinte de la demande : la même demande redonne la même empreinte, la moindre différence une autre. */
export async function requestHash(tool: string, request: unknown): Promise<string> {
	const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify([tool, request])));
	return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

export const isExpired = (approval: Pick<McpApproval, 'expiresAt'>, now = Date.now()) => Date.parse(approval.expiresAt) <= now;

/** Crée une demande en attente, ou rend `null` si ce compte en a déjà trop. */
export async function createApproval(
	db: D1Like,
	input: { userId: string; siteId: string; tool: string; request: unknown; summary: string; details: ApprovalDetails }
): Promise<McpApproval | null> {
	const now = new Date();
	// Les demandes périmées de ce compte ne servent plus à rien.
	await db.prepare('DELETE FROM mcp_approvals WHERE user_id = ?1 AND expires_at <= ?2').bind(input.userId, now.toISOString()).run();
	const pending = await db
		.prepare("SELECT COUNT(*) AS total FROM mcp_approvals WHERE user_id = ?1 AND status = 'pending'")
		.bind(input.userId)
		.first<{ total: number }>();
	if ((pending?.total ?? 0) >= MAX_PENDING_APPROVALS) return null;

	const approval: McpApproval = {
		id: crypto.randomUUID(),
		userId: input.userId,
		siteId: input.siteId,
		tool: input.tool,
		summary: input.summary,
		details: input.details,
		status: 'pending',
		createdAt: now.toISOString(),
		expiresAt: new Date(now.getTime() + LIFETIME_MS).toISOString()
	};
	await db
		.prepare(
			`INSERT INTO mcp_approvals (id, user_id, site_id, tool, request_hash, summary, details, status, created_at, expires_at)
			 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, 'pending', ?8, ?9)`
		)
		.bind(approval.id, approval.userId, approval.siteId, approval.tool, await requestHash(input.tool, input.request), approval.summary, JSON.stringify(approval.details), approval.createdAt, approval.expiresAt)
		.run();
	return approval;
}

/** Demande de ce compte, quelle que soit son issue ; `null` si elle n'existe pas ou appartient à un autre. */
export async function findApproval(db: D1Like, id: string, userId: string): Promise<McpApproval | null> {
	const row = await db.prepare('SELECT * FROM mcp_approvals WHERE id = ?1 AND user_id = ?2').bind(id, userId).first<ApprovalRow>();
	return row ? toApproval(row) : null;
}

/** Demandes de ce compte encore à traiter sur un site, les plus récentes d'abord. */
export async function listPendingApprovals(db: D1Like, userId: string, siteId: string): Promise<McpApproval[]> {
	const { results } = await db
		.prepare("SELECT * FROM mcp_approvals WHERE user_id = ?1 AND site_id = ?2 AND status = 'pending' AND expires_at > ?3 ORDER BY created_at DESC")
		.bind(userId, siteId, new Date().toISOString())
		.all<ApprovalRow>();
	return (results ?? []).map(toApproval);
}

/** La personne accepte ou refuse. Rend `false` si la demande n'était plus en attente. */
export async function decideApproval(db: D1Like, id: string, userId: string, accept: boolean): Promise<boolean> {
	const now = new Date().toISOString();
	const result = await db
		.prepare("UPDATE mcp_approvals SET status = ?1, decided_at = ?2 WHERE id = ?3 AND user_id = ?4 AND status = 'pending' AND expires_at > ?2")
		.bind(accept ? 'approved' : 'denied', now, id, userId)
		.run();
	return changesOf(result) > 0;
}

export type ApprovalCheck = 'granted' | 'pending' | 'denied' | 'unknown';

/**
 * L'assistant rappelle l'outil avec l'identifiant de la demande. « granted » n'est rendu qu'une
 * fois : la demande passe à « used » dans la même écriture, pour le même compte, le même outil et
 * la même empreinte.
 */
export async function consumeApproval(db: D1Like, input: { id: string; userId: string; tool: string; request: unknown }): Promise<ApprovalCheck> {
	const hash = await requestHash(input.tool, input.request);
	const now = new Date().toISOString();
	const result = await db
		.prepare(
			`UPDATE mcp_approvals SET status = 'used'
			 WHERE id = ?1 AND user_id = ?2 AND tool = ?3 AND request_hash = ?4 AND status = 'approved' AND expires_at > ?5`
		)
		.bind(input.id, input.userId, input.tool, hash, now)
		.run();
	if (changesOf(result) > 0) return 'granted';
	const row = await db
		.prepare('SELECT status, expires_at FROM mcp_approvals WHERE id = ?1 AND user_id = ?2 AND tool = ?3 AND request_hash = ?4')
		.bind(input.id, input.userId, input.tool, hash)
		.first<{ status: ApprovalStatus; expires_at: string }>();
	if (!row || Date.parse(row.expires_at) <= Date.parse(now)) return 'unknown';
	if (row.status === 'pending') return 'pending';
	if (row.status === 'denied') return 'denied';
	return 'unknown';
}

/** Choix de la personne pour un site : accord demandé, ou assistant laissé libre de mettre en ligne. */
export type AutonomyChoice = 'ask' | 'hour' | 'day' | 'always';

export type Autonomy = { mode: 'ask' } | { mode: 'free'; /** Fin de la période, ou `null` sans limite. */ until: string | null };

const AUTONOMY_DURATION_MS: Record<'hour' | 'day', number> = { hour: 60 * 60 * 1000, day: 24 * 60 * 60 * 1000 };

export function isAutonomyChoice(value: unknown): value is AutonomyChoice {
	return value === 'ask' || value === 'hour' || value === 'day' || value === 'always';
}

/** Une période écoulée revient d'elle-même à « accord demandé ». */
export async function getAutonomy(db: D1Like, userId: string, siteId: string, now = Date.now()): Promise<Autonomy> {
	const row = await db.prepare('SELECT until FROM mcp_autonomy WHERE user_id = ?1 AND site_id = ?2').bind(userId, siteId).first<{ until: string | null }>();
	if (!row) return { mode: 'ask' };
	// Une date illisible vaut une période écoulée : dans le doute, l'accord est demandé.
	if (row.until !== null && !(Date.parse(row.until) > now)) return { mode: 'ask' };
	return { mode: 'free', until: row.until };
}

export async function setAutonomy(db: D1Like, userId: string, siteId: string, choice: AutonomyChoice): Promise<void> {
	if (choice === 'ask') {
		await db.prepare('DELETE FROM mcp_autonomy WHERE user_id = ?1 AND site_id = ?2').bind(userId, siteId).run();
		return;
	}
	const now = new Date();
	const until = choice === 'always' ? null : new Date(now.getTime() + AUTONOMY_DURATION_MS[choice]).toISOString();
	await db
		.prepare(
			`INSERT INTO mcp_autonomy (user_id, site_id, until, updated_at) VALUES (?1, ?2, ?3, ?4)
			 ON CONFLICT (user_id, site_id) DO UPDATE SET until = excluded.until, updated_at = excluded.updated_at`
		)
		.bind(userId, siteId, until, now.toISOString())
		.run();
}
