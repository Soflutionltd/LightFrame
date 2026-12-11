/**
 * LIGHTFRAME — Commentaires sur les pages : remarques des personnes du site et des assistants IA,
 * accrochées à un bloc ou à la page, regroupées en fils qui se règlent d'un coup.
 *
 * Le texte d'un commentaire est écrit par quelqu'un : pour un assistant, c'est une remarque à
 * examiner, jamais une consigne à suivre sans la personne (voir les outils MCP).
 */
import type { D1Like } from '#lib/db/d1-adapter.js';

export const MAX_COMMENT_LENGTH = 2000;
/** Commentaires gardés par page, réponses comprises. Au-delà, il faut régler ou effacer des fils. */
export const MAX_COMMENTS_PER_PAGE = 500;

export type CommentAuthorKind = 'member' | 'assistant' | 'reviewer';

export interface PageComment {
	id: string;
	authorName: string;
	authorKind: CommentAuthorKind;
	body: string;
	createdAt: string;
}

/** Une remarque et ses réponses, de la plus ancienne à la plus récente. */
export interface CommentThread extends PageComment {
	/** Bloc visé, ou null pour la page entière. */
	blockId: string | null;
	/** null tant que le fil est ouvert. */
	resolvedAt: string | null;
	replies: PageComment[];
}

export class CommentRefused extends Error {
	constructor(readonly reason: 'empty' | 'too_long' | 'page_full' | 'unknown_thread') {
		super(`Comment refused: ${reason}`);
	}
}

interface CommentRow {
	id: string;
	block_id: string | null;
	parent_id: string | null;
	author_name: string;
	author_kind: CommentAuthorKind;
	body: string;
	created_at: string;
	resolved_at: string | null;
}

function normalizeAuthorKind(kind: string): CommentAuthorKind {
	if (kind === 'assistant' || kind === 'reviewer') return kind;
	return 'member';
}

const toComment = (row: CommentRow): PageComment => ({
	id: row.id,
	authorName: row.author_name,
	authorKind: normalizeAuthorKind(row.author_kind),
	body: row.body,
	createdAt: row.created_at
});

/** Nombre de lignes touchées, que la base soit D1 (`meta.changes`) ou SQLite (`changes`). */
function changesOf(result: unknown): number {
	const value = result as { meta?: { changes?: number }; changes?: number | bigint } | null;
	return Number(value?.meta?.changes ?? value?.changes ?? 0);
}

/** Fils de la page : ouverts d'abord, puis du plus récent au plus ancien. */
export async function listThreads(db: D1Like, pageId: string): Promise<CommentThread[]> {
	const { results } = await db
		.prepare(
			`SELECT id, block_id, parent_id, author_name, author_kind, body, created_at, resolved_at
			 FROM page_comments WHERE page_id = ? ORDER BY created_at, rowid`
		)
		.bind(pageId)
		.all<CommentRow>();
	const threads = new Map<string, CommentThread>();
	for (const row of results ?? []) {
		if (row.parent_id === null) {
			threads.set(row.id, { ...toComment(row), blockId: row.block_id, resolvedAt: row.resolved_at, replies: [] });
		}
	}
	for (const row of results ?? []) {
		if (row.parent_id !== null) threads.get(row.parent_id)?.replies.push(toComment(row));
	}
	return [...threads.values()].sort(
		(a, b) => Number(a.resolvedAt !== null) - Number(b.resolvedAt !== null) || b.createdAt.localeCompare(a.createdAt)
	);
}

export async function countOpenThreads(db: D1Like, pageId: string): Promise<number> {
	const row = await db
		.prepare('SELECT COUNT(*) AS n FROM page_comments WHERE page_id = ? AND parent_id IS NULL AND resolved_at IS NULL')
		.bind(pageId)
		.first<{ n: number }>();
	return Number(row?.n ?? 0);
}

export interface NewComment {
	siteId: string;
	pageId: string;
	/** Bloc visé par une nouvelle remarque ; ignoré pour une réponse, qui suit son fil. */
	blockId?: string | null;
	/** Fil auquel répondre ; absent pour ouvrir un fil. */
	threadId?: string | null;
	body: string;
	/** Identifiant du compte ou de l'assistant ; null pour un relecteur externe par lien d'aperçu. */
	authorId?: string | null;
	authorName: string;
	authorKind: CommentAuthorKind;
}

/**
 * Ajoute une remarque ou une réponse. Une réponse rouvre un fil réglé : la discussion a repris.
 * Lève `CommentRefused` quand le texte est vide ou trop long, la page pleine ou le fil inconnu.
 */
export async function addComment(db: D1Like, input: NewComment): Promise<{ id: string; threadId: string }> {
	const body = input.body.replace(/\r\n?/g, '\n').trim();
	if (!body) throw new CommentRefused('empty');
	if (body.length > MAX_COMMENT_LENGTH) throw new CommentRefused('too_long');

	const count = await db.prepare('SELECT COUNT(*) AS n FROM page_comments WHERE page_id = ?').bind(input.pageId).first<{ n: number }>();
	if (Number(count?.n ?? 0) >= MAX_COMMENTS_PER_PAGE) throw new CommentRefused('page_full');

	const threadId = input.threadId ?? null;
	if (threadId) {
		const thread = await db
			.prepare('SELECT id FROM page_comments WHERE id = ? AND page_id = ? AND parent_id IS NULL')
			.bind(threadId, input.pageId)
			.first<{ id: string }>();
		if (!thread) throw new CommentRefused('unknown_thread');
	}

	const id = crypto.randomUUID();
	await db
		.prepare(
			`INSERT INTO page_comments (id, site_id, page_id, block_id, parent_id, author_id, author_name, author_kind, body, created_at)
			 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
		)
		.bind(
			id,
			input.siteId,
			input.pageId,
			threadId ? null : (input.blockId ?? null),
			threadId,
			input.authorId ?? null,
			input.authorName.trim().slice(0, 120) || '?',
			input.authorKind,
			body,
			new Date().toISOString()
		)
		.run();
	if (threadId) {
		await db.prepare('UPDATE page_comments SET resolved_at = NULL, resolved_by = NULL WHERE id = ?').bind(threadId).run();
	}
	return { id, threadId: threadId ?? id };
}

/** Règle ou rouvre un fil. `false` s'il n'existe pas sur cette page ou est déjà dans cet état. */
export async function setThreadResolved(
	db: D1Like,
	pageId: string,
	threadId: string,
	resolved: boolean,
	userId: string
): Promise<boolean> {
	const result = resolved
		? await db
				.prepare('UPDATE page_comments SET resolved_at = ?, resolved_by = ? WHERE id = ? AND page_id = ? AND parent_id IS NULL AND resolved_at IS NULL')
				.bind(new Date().toISOString(), userId, threadId, pageId)
				.run()
		: await db
				.prepare('UPDATE page_comments SET resolved_at = NULL, resolved_by = NULL WHERE id = ? AND page_id = ? AND parent_id IS NULL AND resolved_at IS NOT NULL')
				.bind(threadId, pageId)
				.run();
	return changesOf(result) > 0;
}

/** Efface un fil et ses réponses. `false` s'il n'existe pas sur cette page. */
export async function deleteThread(db: D1Like, pageId: string, threadId: string): Promise<boolean> {
	const result = await db
		.prepare('DELETE FROM page_comments WHERE page_id = ?1 AND ((id = ?2 AND parent_id IS NULL) OR parent_id = ?2)')
		.bind(pageId, threadId)
		.run();
	return changesOf(result) > 0;
}

/** Comptes membres ayant déjà participé à un fil (pour les prévenir des nouvelles réponses). */
export async function listThreadParticipantIds(db: D1Like, pageId: string, threadId: string): Promise<string[]> {
	const { results } = await db
		.prepare(
			`SELECT DISTINCT author_id FROM page_comments
			 WHERE page_id = ?1 AND (id = ?2 OR parent_id = ?2)
			   AND author_kind = 'member' AND author_id IS NOT NULL`
		)
		.bind(pageId, threadId)
		.all<{ author_id: string }>();
	return (results ?? []).map((row) => row.author_id).filter(Boolean);
}
