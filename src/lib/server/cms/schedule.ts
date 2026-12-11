/**
 * LIGHTFRAME — Publication programmée.
 *
 * Une page programmée garde son brouillon modifiable jusqu'à l'heure dite : c'est le brouillon
 * de ce moment-là qui part en ligne, comme dans WordPress. Le déclencheur du Worker passe chaque
 * minute ; une page part donc à la minute exacte choisie.
 *
 * Un article programmé est déjà « publié » avec une date future : le site public ne le montre
 * qu'à partir de cette date, à la seconde près, sans tâche planifiée. Le passage du déclencheur
 * prévient seulement les moteurs de recherche (IndexNow) qu'il vient de paraître.
 */
import type { D1Like } from '#lib/db/d1-adapter.js';
import { publicPostPath } from '#lib/db/redirects.js';
import { getServerDb } from '#lib/db/server.js';
import { notifyIndexNow, siteOrigin } from '#lib/server/indexnow.js';
import { schedulePublicCacheWarm } from '#lib/server/public-cache.js';
import { publicPagePath } from '#lib/server/seo.js';
import { BLOG_PATH } from '#lib/utils/blog.js';
import { publishPage } from './pages.js';

/** Pages mises en ligne par passage : le reste part au passage suivant. */
const BATCH = 20;
/** Intervalle du déclencheur (`[triggers]` de wrangler.toml) : une minute. */
export const TICK_MS = 60_000;

/** Programme (ou, avec `at` null, déprogramme) la mise en ligne du brouillon d'une page. */
export async function schedulePage(db: D1Like, pageId: string, at: string | null, userId: string): Promise<void> {
	await db
		.prepare('UPDATE pages SET publish_at = ?1, publish_by = ?2 WHERE id = ?3')
		.bind(at, at ? userId : null, pageId)
		.run();
}

export interface DueResult {
	published: string[];
	failed: Array<{ id: string; reason: string }>;
}

/** Met en ligne les pages dont l'heure est passée, et signale les articles parus depuis le dernier passage. */
export async function publishDue(db: D1Like, now = Date.now()): Promise<DueResult> {
	const nowIso = new Date(now).toISOString();
	const { results } = await db
		.prepare('SELECT id, publish_by FROM pages WHERE publish_at IS NOT NULL AND publish_at <= ?1 ORDER BY publish_at LIMIT ?2')
		.bind(nowIso, BATCH)
		.all<{ id: string; publish_by: string | null }>();
	const result: DueResult = { published: [], failed: [] };
	const siteDb = getServerDb();
	for (const row of results ?? []) {
		try {
			const page = await publishPage(row.id, row.publish_by ? { createdBy: row.publish_by } : undefined);
			result.published.push(page.id);
			const site = await siteDb.getSite(page.site_id);
			// Sans domaine, l'adresse publique du site est inconnue ici : rien n'est signalé.
			const origin = site ? siteOrigin(site, '') : '';
			if (origin) {
				const path = publicPagePath(page);
				notifyIndexNow(page.site_id, origin, [path]);
				schedulePublicCacheWarm(origin, path);
			}
		} catch (err) {
			// Une page qui ne part pas n'est pas retentée à chaque passage : sa programmation est levée.
			await db.prepare('UPDATE pages SET publish_at = NULL WHERE id = ?1').bind(row.id).run();
			result.failed.push({ id: row.id, reason: err instanceof Error ? err.message : String(err) });
		}
	}

	const { results: posts } = await db
		.prepare(
			`SELECT p.site_id, p.slug, s.custom_domain FROM posts p JOIN sites s ON s.id = p.site_id
			 WHERE p.status = 'published' AND p.published_at > ?1 AND p.published_at <= ?2 AND s.custom_domain IS NOT NULL AND s.custom_domain <> ''`
		)
		.bind(new Date(now - TICK_MS).toISOString(), nowIso)
		.all<{ site_id: string; slug: string; custom_domain: string }>();
	for (const post of posts ?? []) {
		const origin = siteOrigin(post, '');
		if (origin) notifyIndexNow(post.site_id, origin, [publicPostPath({ slug: post.slug, status: 'published' }), BLOG_PATH]);
	}
	return result;
}
