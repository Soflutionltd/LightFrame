/**
 * LIGHTFRAME — Commentaires des articles : écriture publique, lecture, modération.
 *
 * Un commentaire de visiteur est une entrée non fiable : il est nettoyé et borné ici
 * (validateComment), enregistré en attente, et n'apparaît qu'une fois approuvé. Il est rendu
 * comme du texte, jamais comme du HTML.
 */
import type { D1Like } from '#lib/db/d1-adapter.js';
import { formatSiteDate, type ResolvedSiteSettings } from '#lib/utils/site-settings.js';
import { COMMENT_LIMITS, type CommentInput, type CommentStatus, type PublicComment } from '#lib/utils/comments.js';

/** Au plus 5 commentaires par adresse en 10 minutes. */
export const RATE_LIMIT = { count: 5, windowMs: 10 * 60_000 } as const;
/** Un même texte du même auteur sous le même article n'est gardé qu'une fois par jour. */
const DUPLICATE_WINDOW_MS = 24 * 3600_000;
export const ADMIN_PAGE_SIZE = 30;

type BotCheck = 'skipped' | 'passed' | 'unverified';
/** Base capable d'écritures groupées d'un seul tenant (D1, et la base en mémoire des tests). */
export type CommentDb = D1Like & { batch(statements: unknown[]): Promise<unknown> };

/** Empreinte d'une adresse IP, propre au site : l'adresse elle-même n'est jamais gardée. */
export async function ipHash(ip: string, siteId: string, secret: string): Promise<string> {
	const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`lf-comment:${secret}:${siteId}:${ip}`));
	return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

export async function isRateLimited(db: D1Like, hash: string, now = Date.now()): Promise<boolean> {
	if (!hash) return false;
	const row = await db
		.prepare('SELECT COUNT(*) AS total FROM comments WHERE ip_hash = ?1 AND created_at > ?2')
		.bind(hash, new Date(now - RATE_LIMIT.windowMs).toISOString())
		.first<{ total: number }>();
	return Number(row?.total ?? 0) >= RATE_LIMIT.count;
}

/** Article commentable : en ligne, du site, date de publication arrivée. */
export async function commentablePost(db: D1Like, siteId: string, postId: string): Promise<{ id: string; title: string; slug: string } | null> {
	return db
		.prepare(
			`SELECT id, title, slug FROM posts WHERE id = ?1 AND site_id = ?2 AND status = 'published'
			 AND (published_at IS NULL OR published_at <= strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))`
		)
		.bind(postId, siteId)
		.first<{ id: string; title: string; slug: string }>();
}

export interface NewComment extends CommentInput {
	siteId: string;
	postId: string;
	parentId: string | null;
	botCheck: BotCheck;
	lang: string;
	ipHash: string;
}

export type CreateResult = { created: true; id: string } | { created: false; reason: 'duplicate' };

/** Enregistre un commentaire de visiteur, en attente de validation. */
export async function createComment(db: D1Like, input: NewComment, now = new Date()): Promise<CreateResult> {
	const duplicate = await db
		.prepare('SELECT id FROM comments WHERE post_id = ?1 AND author_email = ?2 AND content = ?3 AND created_at > ?4 LIMIT 1')
		.bind(input.postId, input.email, input.content, new Date(now.getTime() - DUPLICATE_WINDOW_MS).toISOString())
		.first<{ id: string }>();
	if (duplicate) return { created: false, reason: 'duplicate' };
	// Une réponse ne vise qu'un commentaire approuvé du même article ; sinon elle reste au premier niveau.
	const parent = input.parentId
		? await db
				.prepare("SELECT id, parent_id FROM comments WHERE id = ?1 AND post_id = ?2 AND status = 'approved'")
				.bind(input.parentId, input.postId)
				.first<{ id: string; parent_id: string | null }>()
		: null;
	const parentId = parent ? (parent.parent_id ?? parent.id) : null;
	const id = crypto.randomUUID();
	const at = now.toISOString();
	await db
		.prepare(
			`INSERT INTO comments (id, site_id, post_id, parent_id, author_name, author_email, content, status, bot_check, lang, ip_hash, created_at, updated_at)
			 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, 'pending', ?8, ?9, ?10, ?11, ?11)`
		)
		.bind(id, input.siteId, input.postId, parentId, input.name.slice(0, COMMENT_LIMITS.name), input.email, input.content, input.botCheck, input.lang, input.ipHash, at)
		.run();
	return { created: true, id };
}

type Settings = Pick<ResolvedSiteSettings, 'language' | 'timezone' | 'dateStyle'>;

/** Commentaires approuvés d'un article, du plus ancien au plus récent. */
export async function approvedComments(db: D1Like, postId: string, settings: Settings): Promise<PublicComment[]> {
	const { results } = await db
		.prepare(
			`SELECT id, parent_id, author_name, author_user, content, created_at FROM comments
			 WHERE post_id = ?1 AND status = 'approved' ORDER BY created_at LIMIT 500`
		)
		.bind(postId)
		.all<{ id: string; parent_id: string | null; author_name: string; author_user: string | null; content: string; created_at: string }>();
	return (results ?? []).map((row) => ({
		id: row.id,
		parentId: row.parent_id,
		name: row.author_name,
		staff: Boolean(row.author_user),
		content: row.content,
		dateIso: row.created_at,
		dateLabel: formatSiteDate(row.created_at, settings)
	}));
}

// ---- Modération

export interface AdminComment {
	id: string;
	postId: string;
	postTitle: string;
	postSlug: string;
	parentId: string | null;
	name: string;
	email: string;
	staff: boolean;
	content: string;
	status: CommentStatus;
	botCheck: BotCheck;
	createdAt: string;
}

export async function countByStatus(db: D1Like, siteId: string): Promise<Record<CommentStatus, number>> {
	const { results } = await db
		.prepare('SELECT status, COUNT(*) AS total FROM comments WHERE site_id = ?1 GROUP BY status')
		.bind(siteId)
		.all<{ status: CommentStatus; total: number }>();
	const counts: Record<CommentStatus, number> = { pending: 0, approved: 0, spam: 0, trash: 0 };
	for (const row of results ?? []) counts[row.status] = Number(row.total);
	return counts;
}

export async function listForModeration(db: D1Like, siteId: string, status: CommentStatus, page: number): Promise<AdminComment[]> {
	const { results } = await db
		.prepare(
			`SELECT c.id, c.post_id, c.parent_id, c.author_name, c.author_email, c.author_user, c.content, c.status, c.bot_check, c.created_at,
			        p.title AS post_title, p.slug AS post_slug
			 FROM comments c LEFT JOIN posts p ON p.id = c.post_id
			 WHERE c.site_id = ?1 AND c.status = ?2 ORDER BY c.created_at DESC LIMIT ?3 OFFSET ?4`
		)
		.bind(siteId, status, ADMIN_PAGE_SIZE, (page - 1) * ADMIN_PAGE_SIZE)
		.all<{
			id: string;
			post_id: string;
			parent_id: string | null;
			author_name: string;
			author_email: string;
			author_user: string | null;
			content: string;
			status: CommentStatus;
			bot_check: BotCheck;
			created_at: string;
			post_title: string | null;
			post_slug: string | null;
		}>();
	return (results ?? []).map((row) => ({
		id: row.id,
		postId: row.post_id,
		postTitle: row.post_title ?? '',
		postSlug: row.post_slug ?? '',
		parentId: row.parent_id,
		name: row.author_name,
		email: row.author_email,
		staff: Boolean(row.author_user),
		content: row.content,
		status: row.status,
		botCheck: row.bot_check,
		createdAt: row.created_at
	}));
}

/** Change le statut de commentaires du site ; ceux d'un autre site sont ignorés. */
export async function setStatus(db: D1Like, siteId: string, ids: string[], status: CommentStatus): Promise<void> {
	const now = new Date().toISOString();
	for (const id of ids) {
		await db.prepare('UPDATE comments SET status = ?1, updated_at = ?2 WHERE id = ?3 AND site_id = ?4').bind(status, now, id, siteId).run();
	}
}

/** Suppression définitive, seulement depuis la corbeille ou les indésirables. Ses réponses partent avec lui. */
export async function deleteForever(db: CommentDb, siteId: string, ids: string[]): Promise<void> {
	for (const id of ids) {
		const row = await db
			.prepare("SELECT id FROM comments WHERE id = ?1 AND site_id = ?2 AND status IN ('trash', 'spam')")
			.bind(id, siteId)
			.first<{ id: string }>();
		if (!row) continue;
		await db.batch([
			db.prepare('DELETE FROM comments WHERE parent_id = ?1 AND site_id = ?2').bind(id, siteId),
			db.prepare('DELETE FROM comments WHERE id = ?1 AND site_id = ?2').bind(id, siteId)
		]);
	}
}

/** Vide la corbeille et les indésirables d'un site ; renvoie le nombre de commentaires supprimés. */
export async function emptyStatus(db: CommentDb, siteId: string, status: 'trash' | 'spam'): Promise<number> {
	const count = await db.prepare('SELECT COUNT(*) AS n FROM comments WHERE site_id = ?1 AND status = ?2').bind(siteId, status).first<{ n: number }>();
	// Deux requêtes quel que soit le nombre : les réponses d'abord, puis les commentaires eux-mêmes.
	await db.batch([
		db.prepare('DELETE FROM comments WHERE site_id = ?1 AND parent_id IN (SELECT id FROM comments WHERE site_id = ?1 AND status = ?2)').bind(siteId, status),
		db.prepare('DELETE FROM comments WHERE site_id = ?1 AND status = ?2').bind(siteId, status)
	]);
	return Number(count?.n ?? 0);
}

/** Réponse d'un membre du site : approuvée d'emblée, signée de son nom, rattachée au fil du commentaire visé. */
export async function replyAsStaff(
	db: CommentDb,
	siteId: string,
	parentId: string,
	author: { id: string; name: string },
	content: string
): Promise<string | null> {
	const parent = await db
		.prepare('SELECT id, post_id, parent_id FROM comments WHERE id = ?1 AND site_id = ?2')
		.bind(parentId, siteId)
		.first<{ id: string; post_id: string; parent_id: string | null }>();
	if (!parent) return null;
	const id = crypto.randomUUID();
	const now = new Date().toISOString();
	await db.batch([
		// Répondre à un commentaire revient à l'approuver : il apparaît avec sa réponse.
		db.prepare("UPDATE comments SET status = 'approved', updated_at = ?1 WHERE id = ?2 AND site_id = ?3").bind(now, parent.parent_id ?? parent.id, siteId),
		db.prepare("UPDATE comments SET status = 'approved', updated_at = ?1 WHERE id = ?2 AND site_id = ?3").bind(now, parent.id, siteId),
		db
			.prepare(
				`INSERT INTO comments (id, site_id, post_id, parent_id, author_name, author_user, content, status, bot_check, created_at, updated_at)
				 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, 'approved', 'skipped', ?8, ?8)`
			)
			.bind(id, siteId, parent.post_id, parent.parent_id ?? parent.id, author.name.slice(0, COMMENT_LIMITS.name), author.id, content, now)
	]);
	return id;
}
