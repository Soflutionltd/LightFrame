/**
 * LIGHTFRAME — GET /feed (et /<langue>/feed) : flux RSS des derniers articles en ligne.
 */
import { error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { getServerD1 } from '#lib/db/server.js';
import { resolvePrimarySite } from '#lib/server/site-loader.js';
import { listPublishedPosts } from '#lib/server/blog.js';
import { buildRss, FEED_SIZE } from '#lib/server/feed.js';
import { loadLinkers, localizePosts, localizeSite, requestLang } from '#lib/server/content-i18n/public.js';
import { resolveSiteSettings } from '#lib/utils/site-settings.js';

export const GET: RequestHandler = async ({ locals, url }) => {
	const site = await resolvePrimarySite();
	const d1 = getServerD1();
	if (!site || !d1) throw error(404, 'Page introuvable');
	const pl = requestLang(site, locals);
	const settings = resolveSiteSettings(site.settings);
	const { posts: found } = await listPublishedPosts(d1, site.id, { ...settings, language: pl.lang }, { limit: FEED_SIZE, offset: 0 });

	let posts = found;
	let shown = site;
	if (pl.secondary) {
		const linker = (await loadLinkers(d1, site.id, pl)).get(pl.lang);
		if (linker) posts = await localizePosts(d1, site.id, found, pl.lang, linker);
		shown = await localizeSite(d1, site, pl.lang);
	}
	const shownSettings = resolveSiteSettings(shown.settings);
	const xml = buildRss({
		title: site.name,
		description: shown.seo_defaults?.description || shownSettings.tagline || '',
		origin: url.origin,
		prefix: pl.prefix,
		lang: pl.lang,
		items: posts.map((post) => ({ title: post.title, path: post.url, summary: post.summary, category: post.category, dateIso: post.dateIso }))
	});
	return new Response(xml, {
		headers: {
			'Content-Type': 'application/rss+xml; charset=utf-8',
			// Un article programmé paraît à l'heure dite : le flux n'est pas gardé plus de 5 minutes.
			'Cache-Control': 'public, max-age=300'
		}
	});
};
