/**
 * LIGHTFRAME — Liste des articles (instance mono-site), paginée par `?page=`.
 *
 * Une page publiée de slug `blog` remplace la liste par défaut : ses blocs BlogList
 * reçoivent alors la page d'articles demandée.
 */
import { error } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { getServerDb } from '#lib/db/server.js';
import { loadSitePage, resolvePrimarySite } from '#lib/server/site-loader.js';
import { canServeStatic } from '#lib/server/static-page.js';
import { resolvePreview } from '#lib/server/preview.js';
import { handleInquiry } from '#lib/server/inquiry-action.js';
import { BLOG_PAGE_SLUG, blogIndexPage } from '#lib/templates/blog.js';
import { blogPageHref, parseBlogPage } from '#lib/utils/blog.js';
import { resolveSiteSettings } from '#lib/utils/site-settings.js';

export const load: PageServerLoad = async (event) => {
	const site = await resolvePrimarySite();
	if (!site) throw error(404, 'Page introuvable');
	const blogPage = parseBlogPage(event.url.searchParams.get('page'));
	if (blogPage === null) throw error(404, 'Page introuvable');

	const preview = await resolvePreview(event, site.id);
	const db = getServerDb();
	const cmsPage =
		(await db.getPageBySlug(site.id, BLOG_PAGE_SLUG)) ?? (await db.getPageBySlug(site.id, `/${BLOG_PAGE_SLUG}`));
	const ownPage = cmsPage && (cmsPage.status === 'published' || preview) ? cmsPage : null;
	const pageRow = ownPage ?? blogIndexPage(site, resolveSiteSettings(site.settings).postsPerPage);

	const data = await loadSitePage(event.locals, site, pageRow, event.url.origin, { preview, blogPage });
	if (!data.blogPaging && blogPage > 1) throw error(404, 'Page introuvable');
	// Sans article ni page `blog`, la liste par défaut serait une page vide.
	if (!ownPage && !preview && data.blogPaging?.total === 0) throw error(404, 'Page introuvable');

	const page =
		blogPage > 1
			? { ...data.page, seo: { ...data.page.seo, canonical: `${event.url.origin}${data.i18n.prefix}${blogPageHref(blogPage)}` } }
			: data.page;
	const result = { ...data, page, editable: data.editable && Boolean(ownPage) };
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
