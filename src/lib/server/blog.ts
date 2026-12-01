/**
 * LIGHTFRAME — Lecture des articles publiés pour le site public (D1).
 */

import type { D1Like } from '#lib/db/d1-adapter.js';
import { formatSiteDate, type ResolvedSiteSettings } from '#lib/utils/site-settings.js';
import { postSummary, postUrlPath, type PublicPost, type PublicPostDetail } from '#lib/utils/blog.js';
import { parseStoredRichDoc } from '#lib/utils/rich-text.js';
import type { PostDraft } from '#lib/utils/post-draft.js';

type DateSettings = Pick<ResolvedSiteSettings, 'language' | 'timezone' | 'dateStyle'>;

interface PostRow {
	id: string;
	slug: string;
	title: string;
	excerpt: string;
	content: string;
	content_doc?: string | null;
	featured_image: string;
	category: string;
	tags: string;
	published_at: string | null;
	updated_at: string;
}

const COLUMNS = 'id, slug, title, excerpt, featured_image, category, tags, published_at, updated_at';
const NEWEST_FIRST = 'COALESCE(published_at, updated_at) DESC, id';
/**
 * Article visible sur le site : publié, et sa date de publication arrivée. Un article publié avec
 * une date future est programmé : il paraît de lui-même à cette date.
 */
export const LIVE_POST = "status = 'published' AND (published_at IS NULL OR published_at <= strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))";

function parseTags(raw: string): string[] {
	const parsed: unknown = JSON.parse(raw || '[]');
	return Array.isArray(parsed) ? parsed.filter((tag): tag is string => typeof tag === 'string') : [];
}

function toPublicPost(row: PostRow, settings: DateSettings): PublicPost {
	const dateIso = row.published_at ?? row.updated_at;
	return {
		id: row.id,
		slug: row.slug,
		url: postUrlPath(row.slug),
		title: row.title,
		summary: postSummary(row.excerpt, row.content),
		image: row.featured_image,
		category: row.category,
		tags: parseTags(row.tags),
		dateIso,
		dateLabel: formatSiteDate(dateIso, settings),
		updatedAt: row.updated_at
	};
}

/** Ligne d'article avec les champs de son brouillon (aperçu). */
function draftRow(row: PostRow, raw: string): PostRow {
	const draft = JSON.parse(raw) as PostDraft;
	return {
		...row,
		title: draft.title ?? row.title,
		excerpt: draft.excerpt ?? row.excerpt,
		content: draft.content ?? row.content,
		content_doc: draft.content_doc !== undefined ? JSON.stringify(draft.content_doc) : row.content_doc,
		featured_image: draft.featured_image ?? row.featured_image,
		category: draft.category ?? row.category,
		tags: draft.tags ? JSON.stringify(draft.tags) : row.tags
	};
}

/** Articles en ligne, du plus récent au plus ancien, et leur nombre total. */
export async function listPublishedPosts(
	db: D1Like,
	siteId: string,
	settings: DateSettings,
	window: { limit: number; offset: number }
): Promise<{ posts: PublicPost[]; total: number }> {
	const [list, count] = await Promise.all([
		db
			.prepare(
				`SELECT ${COLUMNS}, substr(content, 1, 600) AS content FROM posts
				 WHERE site_id = ? AND ${LIVE_POST} ORDER BY ${NEWEST_FIRST} LIMIT ? OFFSET ?`
			)
			.bind(siteId, window.limit, window.offset)
			.all<PostRow>(),
		db
			.prepare(`SELECT COUNT(*) AS total FROM posts WHERE site_id = ? AND ${LIVE_POST}`)
			.bind(siteId)
			.first<{ total: number }>()
	]);
	return {
		posts: (list.results ?? []).map((row) => toPublicPost(row, settings)),
		total: Number(count?.total ?? 0)
	};
}

/** Article servi à `/blog/<slug>` ; les brouillons seulement en aperçu. */
export async function getPublishedPost(
	db: D1Like,
	siteId: string,
	slug: string,
	settings: DateSettings,
	includeDrafts: boolean
): Promise<PublicPostDetail | null> {
	const found = await db
		.prepare(
			`SELECT ${COLUMNS}, content, content_doc${includeDrafts ? ', draft' : ''} FROM posts WHERE site_id = ? AND slug = ?${includeDrafts ? '' : ` AND ${LIVE_POST}`}`
		)
		.bind(siteId, slug)
		.first<PostRow & { draft?: string | null }>();
	// En aperçu, un article en ligne montre ses modifications en attente (brouillon).
	const row = found && found.draft ? draftRow(found, found.draft) : found;
	return row
		? { ...toPublicPost(row, settings), content: row.content, contentDoc: parseStoredRichDoc(row.content_doc) }
		: null;
}

/** Adresses des articles en ligne pour le plan du site. */
export async function publishedPostEntries(
	db: D1Like,
	siteId: string
): Promise<Array<{ slug: string; updated_at: string }>> {
	const { results } = await db
		.prepare(`SELECT slug, updated_at FROM posts WHERE site_id = ? AND ${LIVE_POST} ORDER BY ${NEWEST_FIRST}`)
		.bind(siteId)
		.all<{ slug: string; updated_at: string }>();
	return results ?? [];
}
