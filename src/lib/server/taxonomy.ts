/**
 * LIGHTFRAME — Catégories et étiquettes des articles.
 *
 * Il n'y a pas de table dédiée : une catégorie (`posts.category`) ou une étiquette
 * (`posts.tags`, tableau JSON) existe tant qu'un article la porte. Renommer vers un nom
 * déjà utilisé fusionne les deux ; supprimer la retire des articles, qui restent.
 */

import type { D1Like } from '#lib/db/d1-adapter.js';
import { m } from '#lib/paraglide/messages.js';

export type TaxonomyKind = 'category' | 'tag';

export const TERM_MAX_LENGTH = 60;

export class TaxonomyError extends Error {}

export interface Term {
	name: string;
	posts: number;
	published: number;
}

export async function listTerms(db: D1Like, siteId: string, kind: TaxonomyKind): Promise<Term[]> {
	const sql =
		kind === 'category'
			? `SELECT category AS name, COUNT(*) AS posts, SUM(status = 'published') AS published
			   FROM posts WHERE site_id = ? AND category <> '' GROUP BY category`
			: `SELECT tag.value AS name, COUNT(DISTINCT posts.id) AS posts, COUNT(DISTINCT CASE WHEN posts.status = 'published' THEN posts.id END) AS published
			   FROM posts, json_each(posts.tags) AS tag
			   WHERE posts.site_id = ? AND json_valid(posts.tags) AND tag.type = 'text' AND tag.value <> '' GROUP BY tag.value`;
	const { results } = await db.prepare(sql).bind(siteId).all<{ name: string; posts: number; published: number }>();
	return (results ?? [])
		.map((row) => ({ name: row.name, posts: Number(row.posts), published: Number(row.published) }))
		.sort((a, b) => a.name.localeCompare(b.name, 'fr', { sensitivity: 'base' }));
}

export function parseTermName(raw: unknown): string {
	const name = typeof raw === 'string' ? raw.replace(/\s+/g, ' ').trim() : '';
	if (!name) throw new TaxonomyError(m.taxo_err_empty());
	if (name.length > TERM_MAX_LENGTH) throw new TaxonomyError(m.taxo_err_too_long({ max: TERM_MAX_LENGTH }));
	if (name.includes(',')) throw new TaxonomyError(m.taxo_err_comma());
	return name;
}

async function postsWithTag(db: D1Like, siteId: string, tag: string) {
	const { results } = await db
		.prepare(
			`SELECT DISTINCT posts.id, posts.tags FROM posts, json_each(posts.tags) AS tag
			 WHERE posts.site_id = ? AND json_valid(posts.tags) AND tag.value = ?`
		)
		.bind(siteId, tag)
		.all<{ id: string; tags: string }>();
	return results ?? [];
}

async function rewriteTags(db: D1Like, siteId: string, from: string, replace: (tags: string[]) => string[]): Promise<number> {
	const rows = await postsWithTag(db, siteId, from);
	const now = new Date().toISOString();
	for (const row of rows) {
		const tags = JSON.parse(row.tags) as unknown[];
		const next = replace(tags.filter((tag): tag is string => typeof tag === 'string'));
		await db
			.prepare('UPDATE posts SET tags = ?, updated_at = ? WHERE id = ? AND site_id = ?')
			.bind(JSON.stringify([...new Set(next)]), now, row.id, siteId)
			.run();
	}
	return rows.length;
}

/** Renomme (ou fusionne) ; renvoie le nombre d'articles modifiés. */
export async function renameTerm(db: D1Like, siteId: string, kind: TaxonomyKind, rawFrom: unknown, rawTo: unknown): Promise<number> {
	const from = typeof rawFrom === 'string' ? rawFrom : '';
	const to = parseTermName(rawTo);
	if (!from) throw new TaxonomyError(m.taxo_err_not_found());
	if (from === to) return 0;
	if (kind === 'category') {
		const { results } = await db
			.prepare('SELECT id FROM posts WHERE site_id = ? AND category = ?')
			.bind(siteId, from)
			.all<{ id: string }>();
		await db
			.prepare('UPDATE posts SET category = ?, updated_at = ? WHERE site_id = ? AND category = ?')
			.bind(to, new Date().toISOString(), siteId, from)
			.run();
		return results?.length ?? 0;
	}
	return rewriteTags(db, siteId, from, (tags) => tags.map((tag) => (tag === from ? to : tag)));
}

/** Retire la catégorie ou l'étiquette des articles ; renvoie le nombre d'articles modifiés. */
export async function removeTerm(db: D1Like, siteId: string, kind: TaxonomyKind, rawName: unknown): Promise<number> {
	const name = typeof rawName === 'string' ? rawName : '';
	if (!name) throw new TaxonomyError(m.taxo_err_not_found());
	if (kind === 'category') {
		const { results } = await db
			.prepare('SELECT id FROM posts WHERE site_id = ? AND category = ?')
			.bind(siteId, name)
			.all<{ id: string }>();
		await db
			.prepare("UPDATE posts SET category = '', updated_at = ? WHERE site_id = ? AND category = ?")
			.bind(new Date().toISOString(), siteId, name)
			.run();
		return results?.length ?? 0;
	}
	return rewriteTags(db, siteId, name, (tags) => tags.filter((tag) => tag !== name));
}
