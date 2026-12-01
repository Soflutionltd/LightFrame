/**
 * LIGHTFRAME — Brouillon, mise à jour et versions d'un article (D1).
 *
 * Un article en ligne se modifie dans `posts.draft` ; « Mettre à jour » applique le brouillon
 * et garde l'état précédent dans `post_versions`. Chaque écriture porte la révision lue : une
 * écriture partie d'une révision périmée est refusée (409), personne n'écrase l'autre.
 */
import { createD1DatabaseAdapter, type D1Like } from '#lib/db/d1-adapter.js';
import type { Post } from '#lib/supabase/posts.js';
import { draftDiffers, pickDraft, withDraft, type PostDraft } from '#lib/utils/post-draft.js';

/** Versions gardées par article ; les plus anciennes partent. */
export const KEPT_POST_VERSIONS = 30;

export class PostConflictError extends Error {
	constructor(readonly current: Post) {
		super('L’article a été modifié depuis votre dernière lecture.');
		this.name = 'PostConflictError';
	}
}

/** Nombre de lignes touchées, que la base soit D1 (`meta.changes`) ou SQLite (`changes`). */
function changesOf(result: unknown): number {
	const value = result as { meta?: { changes?: number }; changes?: number | bigint } | null;
	return Number(value?.meta?.changes ?? value?.changes ?? 0);
}

async function reload(db: D1Like, postId: string): Promise<Post> {
	const post = await createD1DatabaseAdapter(db).getPost(postId);
	if (!post) throw new Error('Article introuvable.');
	return post;
}

/**
 * Enregistre les champs modifiés d'un article en ligne dans son brouillon. Un brouillon qui
 * revient à l'état publié est effacé. `expectedRevision` absent : écriture sans contrôle.
 */
export async function saveDraft(db: D1Like, post: Post, fields: PostDraft, expectedRevision?: number): Promise<Post> {
	const merged: PostDraft = { ...(post.draft ?? {}), ...pickDraft(fields as Record<string, unknown>) };
	const stored = draftDiffers(post, merged) ? JSON.stringify(merged) : null;
	const guard = expectedRevision === undefined ? '' : ' AND revision = ?3';
	const statement = db.prepare(`UPDATE posts SET draft = ?1, revision = revision + 1 WHERE id = ?2${guard}`);
	const result = await (expectedRevision === undefined ? statement.bind(stored, post.id) : statement.bind(stored, post.id, expectedRevision)).run();
	if (changesOf(result) === 0) throw new PostConflictError(await reload(db, post.id));
	return reload(db, post.id);
}

/** Vérifie la révision avant une écriture directe (article hors ligne). */
export function assertRevision(post: Post, expectedRevision?: number): void {
	if (expectedRevision !== undefined && (post.revision ?? 0) !== expectedRevision) throw new PostConflictError(post);
}

/** État en ligne d'un article, tel que gardé dans une version. */
function snapshotOf(post: Post): PostDraft {
	return pickDraft(post as unknown as Record<string, unknown>);
}

async function keepVersion(db: D1Like, post: Post, kind: 'publish' | 'restore', userId: string | null): Promise<void> {
	await db
		.prepare('INSERT INTO post_versions (id, post_id, site_id, snapshot, kind, created_by, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)')
		.bind(crypto.randomUUID(), post.id, post.site_id, JSON.stringify(snapshotOf(post)), kind, userId, new Date().toISOString())
		.run();
	await db
		.prepare(
			`DELETE FROM post_versions WHERE post_id = ?1 AND id NOT IN
			 (SELECT id FROM post_versions WHERE post_id = ?1 ORDER BY created_at DESC LIMIT ?2)`
		)
		.bind(post.id, KEPT_POST_VERSIONS)
		.run();
}

/** « Mettre à jour » : le brouillon devient l'article en ligne ; l'état précédent est gardé. */
export async function publishDraft(db: D1Like, post: Post, userId: string, expectedRevision?: number): Promise<Post> {
	assertRevision(post, expectedRevision);
	if (!post.draft || !draftDiffers(post, post.draft)) {
		await db.prepare('UPDATE posts SET draft = NULL WHERE id = ?1').bind(post.id).run();
		return reload(db, post.id);
	}
	await keepVersion(db, post, 'publish', userId);
	// L'écriture passe par l'adaptateur : adresse changée = redirection, révision augmentée.
	await createD1DatabaseAdapter(db).updatePost(post.id, post.draft);
	await db.prepare('UPDATE posts SET draft = NULL WHERE id = ?1').bind(post.id).run();
	return reload(db, post.id);
}

/** Abandonne les modifications en attente : l'article reste tel qu'en ligne. */
export async function discardDraft(db: D1Like, post: Post, expectedRevision?: number): Promise<Post> {
	assertRevision(post, expectedRevision);
	await db.prepare('UPDATE posts SET draft = NULL, revision = revision + 1 WHERE id = ?1').bind(post.id).run();
	return reload(db, post.id);
}

export interface PostVersion {
	id: string;
	kind: 'publish' | 'restore';
	createdBy: string | null;
	createdAt: string;
	title: string;
}

export async function listPostVersions(db: D1Like, postId: string): Promise<PostVersion[]> {
	const { results } = await db
		.prepare('SELECT id, kind, created_by, created_at, snapshot FROM post_versions WHERE post_id = ?1 ORDER BY created_at DESC LIMIT ?2')
		.bind(postId, KEPT_POST_VERSIONS)
		.all<{ id: string; kind: 'publish' | 'restore'; created_by: string | null; created_at: string; snapshot: string }>();
	return (results ?? []).map((row) => ({
		id: row.id,
		kind: row.kind,
		createdBy: row.created_by,
		createdAt: row.created_at,
		title: (JSON.parse(row.snapshot) as PostDraft).title ?? ''
	}));
}

/**
 * Restaure une version. Article en ligne : elle devient le brouillon, à relire avant « Mettre à
 * jour ». Article hors ligne : elle remplace son contenu, l'état actuel étant gardé avant.
 */
export async function restorePostVersion(db: D1Like, post: Post, versionId: string, userId: string): Promise<Post | null> {
	const row = await db
		.prepare('SELECT snapshot FROM post_versions WHERE id = ?1 AND post_id = ?2')
		.bind(versionId, post.id)
		.first<{ snapshot: string }>();
	if (!row) return null;
	const snapshot = pickDraft(JSON.parse(row.snapshot) as Record<string, unknown>);
	if (post.status === 'published') return saveDraft(db, { ...post, draft: null }, snapshot);
	await keepVersion(db, withDraft(post, post.draft), 'restore', userId);
	await createD1DatabaseAdapter(db).updatePost(post.id, snapshot);
	return reload(db, post.id);
}

