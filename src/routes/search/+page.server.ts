/**
 * LIGHTFRAME — Recherche sur le site (instance mono-site) : /search?q=… et /<langue>/search?q=…
 *
 * Une page publiée de slug `search` remplace la page par défaut. Les pages de résultats ne sont
 * jamais indexées par les moteurs.
 */
import { error } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { getServerD1, getServerDb } from '#lib/db/server.js';
import { loadSitePage, resolvePrimarySite } from '#lib/server/site-loader.js';
import { canServeStatic } from '#lib/server/static-page.js';
import { resolvePreview } from '#lib/server/preview.js';
import { handleInquiry } from '#lib/server/inquiry-action.js';
import { loadLinkers, requestLang, type Linker } from '#lib/server/content-i18n/public.js';
import { searchSite } from '#lib/server/search.js';
import { SEARCH_PAGE_SLUG, searchIndexPage } from '#lib/templates/search.js';
import { SEARCH_PATH, type SearchView } from '#lib/utils/search.js';
import { resolveSiteSettings } from '#lib/utils/site-settings.js';

export const load: PageServerLoad = async (event) => {
	const site = await resolvePrimarySite();
	if (!site) throw error(404, 'Page introuvable');
	const preview = await resolvePreview(event, site.id);
	const db = getServerDb();
	const d1 = getServerD1();
	const pl = requestLang(site, event.locals);

	const cmsPage =
		(await db.getPageBySlug(site.id, SEARCH_PAGE_SLUG)) ?? (await db.getPageBySlug(site.id, `/${SEARCH_PAGE_SLUG}`));
	const ownPage = cmsPage && (cmsPage.status === 'published' || preview) ? cmsPage : null;
	const pageRow = ownPage ?? searchIndexPage(site, pl.lang);
	const linkers = d1 && pl.languages.length > 1 ? await loadLinkers(d1, site.id, pl) : new Map<string, Linker>();
	const data = await loadSitePage(event.locals, site, pageRow, event.url.origin, {
		preview,
		linkers,
		synthetic: !ownPage,
		mainPath: SEARCH_PATH
	});

	const query = event.url.searchParams.get('q') ?? '';
	const linker = linkers.get(pl.lang);
	const search: SearchView =
		query.trim() && d1
			? await searchSite(
					{
						db: d1,
						siteId: site.id,
						secondary: pl.secondary && linker ? { lang: pl.lang, linker } : null,
						settings: { ...resolveSiteSettings(site.settings), language: pl.lang }
					},
					query
				)
			: { query: query.trim(), tooShort: false, results: [] };

	const result = {
		...data,
		page: { ...data.page, seo: { ...data.page.seo, noindex: true } },
		editable: data.editable && Boolean(ownPage),
		search
	};
	event.locals.lfStatic = canServeStatic(result);
	return result;
};

export const actions: Actions = {
	inquiry: async ({ request, url, getClientAddress }) => {
		const site = await resolvePrimarySite();
		if (!site) throw error(404, 'Page introuvable');
		return handleInquiry({ request, url, site, clientAddress: getClientAddress() });
	}
};
