/**
 * LIGHTFRAME — Fiche d'un article (instance mono-site).
 *
 * Le contenu vient du gabarit `_templates/post` s'il existe en base, sinon du
 * gabarit par défaut ; ses blocs lisent l'article courant via `bindings` (`item.*`).
 * Sans article à cette adresse, une page du CMS de même slug est servie.
 */
import { error } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { getServerD1, getServerDb } from '#lib/db/server.js';
import { loadSiteAndPage, loadSitePage, resolvePrimarySite } from '#lib/server/site-loader.js';
import { canServeStatic } from '#lib/server/static-page.js';
import { resolvePreview } from '#lib/server/preview.js';
import { handleInquiry } from '#lib/server/inquiry-action.js';
import { handleComment } from '#lib/server/comment-action.js';
import { approvedComments } from '#lib/server/comments.js';
import { threadComments, type PostCommentsView } from '#lib/utils/comments.js';
import { getPublishedPost } from '#lib/server/blog.js';
import { postStructuredData } from '#lib/server/structured-data.js';
import { POST_TEMPLATE_SLUG, postDetailTemplate, withRichContent } from '#lib/templates/blog.js';
import { publicPageContent } from '#lib/utils/page-content.js';
import { resolveSiteSettings } from '#lib/utils/site-settings.js';
import { postUrlPath } from '#lib/utils/blog.js';
import { findTranslatedPostId, loadLinkers, localizePost, requestLang } from '#lib/server/content-i18n/public.js';
import { readSlugs } from '#lib/server/content-i18n/store.js';
import { redirect } from '@sveltejs/kit';
import type { Page } from '#lib/types/index.js';

export const load: PageServerLoad = async (event) => {
	const { params, locals } = event;
	const site = await resolvePrimarySite();
	if (!site) throw error(404, 'Page introuvable');

	const preview = await resolvePreview(event, site.id);
	const d1 = getServerD1();
	const pl = requestLang(site, locals);
	const settings = resolveSiteSettings(site.settings);
	let slug = params.slug;
	if (pl.secondary && d1) {
		// Adresse traduite d'abord (/en/blog/opening), puis celle d'origine, qui renvoie vers la traduite.
		const translatedId = await findTranslatedPostId(d1, site.id, pl.lang, slug);
		const original = translatedId
			? await d1.prepare('SELECT slug FROM posts WHERE id = ?1 AND site_id = ?2').bind(translatedId, site.id).first<{ slug: string }>()
			: null;
		if (original) {
			slug = original.slug;
		} else {
			const row = await d1.prepare('SELECT id FROM posts WHERE site_id = ?1 AND slug = ?2').bind(site.id, slug).first<{ id: string }>();
			const translated = row ? (await readSlugs(d1, site.id, 'post', pl.lang)).get(row.id) : undefined;
			if (translated && translated !== slug) throw redirect(301, `${pl.prefix}/blog/${encodeURIComponent(translated)}`);
		}
	}
	const found = d1 ? await getPublishedPost(d1, site.id, slug, settings, preview) : null;
	const linkers = d1 && pl.languages.length > 1 ? await loadLinkers(d1, site.id, pl) : new Map();
	const linker = linkers.get(pl.lang);
	const post = found && pl.secondary && d1 && linker ? await localizePost(d1, site.id, found, pl.lang, linker) : found;
	if (!post) {
		const data = await loadSiteAndPage(locals, site, `blog/${params.slug}`, event.url.origin, preview);
		return { ...data, scope: {} };
	}

	const db = getServerDb();
	const templatePage = await db.getPageBySlug(site.id, POST_TEMPLATE_SLUG);
	const templateBlocks = !templatePage
		? postDetailTemplate()
		: preview
			? (templatePage.content?.blocks ?? [])
			: templatePage.status === 'published'
				? publicPageContent(templatePage).blocks
				: postDetailTemplate();

	// Page synthétique : le renderer public consomme le même format qu'une page réelle.
	const content = { blocks: withRichContent(templateBlocks) };
	const page: Page = {
		id: templatePage?.id ?? 'post-template',
		site_id: site.id,
		title: post.title,
		slug: `blog/${post.slug}`,
		content,
		published_content: content,
		seo: {
			title: `${post.title} — ${site.name}`,
			description: post.summary,
			image: post.image || site.seo_defaults?.image
		},
		is_homepage: false,
		status: 'published',
		created_at: post.dateIso,
		updated_at: post.updatedAt
	};

	const data = await loadSitePage(locals, site, page, event.url.origin, {
		preview,
		structuredData: postStructuredData(site, post, event.url.origin),
		mainPath: postUrlPath(slug),
		linkers,
		synthetic: true
	});
	// Commentaires ouverts : approuvés seulement, dans l'ordre de leur envoi.
	let comments: PostCommentsView | null = null;
	if (settings.comments && d1) {
		const list = await approvedComments(d1, post.id, { ...settings, language: pl.lang });
		comments = { postId: post.id, threads: threadComments(list), count: list.length };
	}
	const result = { ...data, editable: false, scope: { item: post }, comments };
	// Les commentaires (réponse, anti-robot) ont besoin de l'hydratation.
	locals.lfStatic = !comments && canServeStatic(result);
	return result;
};

export const actions: Actions = {
	comment: async ({ request, url, getClientAddress }) => {
		const site = await resolvePrimarySite();
		if (!site) throw error(404, 'Page introuvable');
		return handleComment({ request, url, site, clientAddress: getClientAddress() });
	},
	inquiry: async ({ request, url, getClientAddress }) => {
		const site = await resolvePrimarySite();
		if (!site) throw error(404, 'Page introuvable');
		return handleInquiry({ request, url, site, clientAddress: getClientAddress() });
	}
};
