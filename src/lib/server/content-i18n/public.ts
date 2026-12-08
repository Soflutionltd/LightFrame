/**
 * LIGHTFRAME — Site public dans une langue secondaire.
 *
 * Les pages sont chargées comme d'habitude, puis leurs textes sont remplacés par ceux de la langue
 * demandée, juste avant l'affichage. Un texte sans traduction garde la langue principale : une page
 * n'est jamais vide. Les liens internes pointent vers la même langue.
 */
import { error, redirect } from '@sveltejs/kit';
import type { D1Like } from '#lib/db/d1-adapter.js';
import { isLocalizablePath } from '#lib/content-i18n/lang.js';
import { translateRich } from '#lib/content-i18n/rich.js';
import { translateBlocks, translateField, translateMenu, type TranslationLookup } from '#lib/content-i18n/strings.js';
import type { MenuItem } from '#lib/types/content.js';
import type { Block, Page, Site } from '#lib/types/index.js';
import type { PublicPost, PublicPostDetail } from '#lib/utils/blog.js';
import { BLOG_PATH } from '#lib/utils/blog.js';
import { resolveSiteSettings, siteLanguages, type SiteLanguage } from '#lib/utils/site-settings.js';
import { lookupOf, ownerOfSlug, readManyTranslations, readTranslations } from './store.js';

export interface PublicLang {
	/** Langue servie. */
	lang: SiteLanguage;
	/** Langue principale du site. */
	main: SiteLanguage;
	/** Préfixe des adresses de la langue servie : '' pour la principale, `/en` sinon. */
	prefix: string;
	secondary: boolean;
	languages: SiteLanguage[];
}

/** Langue servie pour cette requête ; 404 pour une langue que le site ne propose pas. */
export function requestLang(site: Site, locals: App.Locals): PublicLang {
	const settings = resolveSiteSettings(site.settings);
	const languages = siteLanguages(settings);
	const requested = locals.contentLang;
	if (!requested) return { lang: settings.language, main: settings.language, prefix: '', secondary: false, languages };
	// `/fr/…` sur un site en français : l'adresse officielle n'a pas de préfixe.
	if (requested === settings.language) throw redirect(301, locals.unprefixedPath ?? '/');
	if (!(settings.languages as string[]).includes(requested)) throw error(404, 'Page introuvable');
	const lang = requested as SiteLanguage;
	return { lang, main: settings.language, prefix: `/${lang}`, secondary: true, languages };
}

const trim = (slug: string) => slug.replace(/^\/+|\/+$/g, '');

/** Traduit les adresses internes d'une langue : `/a-propos` devient `/en/about`. */
export class Linker {
	constructor(
		readonly lang: string,
		readonly secondary: boolean,
		/** Chemin d'une page dans la langue principale → son identifiant. */
		private pagesByPath: Map<string, string>,
		private pageSlugs: Map<string, string>,
		/** Adresse d'un article dans la langue principale → son identifiant. */
		private postsBySlug: Map<string, string>,
		private postSlugs: Map<string, string>
	) {}

	href(target: string): string {
		if (!this.secondary || typeof target !== 'string' || !isLocalizablePath(target)) return target;
		const cut = target.search(/[?#]/);
		const path = cut < 0 ? target : target.slice(0, cut);
		const rest = cut < 0 ? '' : target.slice(cut);
		const clean = path.length > 1 ? path.replace(/\/+$/, '') : path;
		const prefix = `/${this.lang}`;
		if (clean === '/') return `${prefix}${rest}`;
		const pageId = this.pagesByPath.get(clean);
		const translatedPage = pageId ? this.pageSlugs.get(pageId) : undefined;
		if (translatedPage) return `${prefix}/${trim(translatedPage)}${rest}`;
		if (clean.startsWith(`${BLOG_PATH}/`)) {
			let slug = clean.slice(BLOG_PATH.length + 1);
			try {
				slug = decodeURIComponent(slug);
			} catch {
				// Lien saisi avec un « % » isolé : gardé tel quel plutôt que de faire tomber la page.
			}
			const postId = this.postsBySlug.get(slug);
			const translatedPost = postId ? this.postSlugs.get(postId) : undefined;
			if (translatedPost) return `${prefix}${BLOG_PATH}/${encodeURIComponent(translatedPost)}${rest}`;
		}
		return `${prefix}${clean}${rest}`;
	}
}

/** Adresses des pages et articles d'un site, et leurs traductions dans chaque langue secondaire. */
export async function loadLinkers(db: D1Like, siteId: string, pl: Pick<PublicLang, 'main' | 'languages'>): Promise<Map<string, Linker>> {
	const [pages, posts] = await Promise.all([
		db.prepare('SELECT id, slug, is_homepage FROM pages WHERE site_id = ?1').bind(siteId).all<{ id: string; slug: string; is_homepage: number }>(),
		db.prepare('SELECT id, slug FROM posts WHERE site_id = ?1').bind(siteId).all<{ id: string; slug: string }>()
	]);
	const pagesByPath = new Map<string, string>();
	for (const page of pages.results ?? []) {
		if (page.is_homepage !== 1) pagesByPath.set(`/${trim(page.slug)}`, page.id);
	}
	const postsBySlug = new Map((posts.results ?? []).map((post) => [post.slug, post.id]));
	// Toutes les adresses traduites du site en une lecture, rangées par langue et par type.
	const { results: slugRows } = await db
		.prepare('SELECT owner_type, owner_id, lang, slug FROM translation_slugs WHERE site_id = ?1')
		.bind(siteId)
		.all<{ owner_type: 'page' | 'post'; owner_id: string; lang: string; slug: string }>();
	const slugsOf = (lang: string, type: 'page' | 'post') =>
		new Map((slugRows ?? []).filter((row) => row.lang === lang && row.owner_type === type).map((row) => [row.owner_id, row.slug]));
	const linkers = new Map<string, Linker>();
	for (const lang of pl.languages) {
		const secondary = lang !== pl.main;
		linkers.set(lang, new Linker(lang, secondary, pagesByPath, slugsOf(lang, 'page'), postsBySlug, slugsOf(lang, 'post')));
	}
	return linkers;
}

/** Page d'une langue secondaire à cette adresse : par son adresse traduite, sinon d'origine. */
export async function findTranslatedPageId(db: D1Like, siteId: string, lang: string, pathKey: string): Promise<string | null> {
	return ownerOfSlug(db, siteId, 'page', lang, trim(pathKey));
}

export async function findTranslatedPostId(db: D1Like, siteId: string, lang: string, slug: string): Promise<string | null> {
	return ownerOfSlug(db, siteId, 'post', lang, slug);
}

const LINK_PROP = /^(link|href|askPage)$|Link$/;

/** Liens internes des blocs vers la langue servie. */
export function localizeBlockLinks(blocks: Block[], linker: Linker): Block[] {
	const localize = (props: Record<string, unknown>) => {
		for (const [name, value] of Object.entries(props)) {
			if (typeof value === 'string' && LINK_PROP.test(name)) props[name] = linker.href(value);
			if (Array.isArray(value)) {
				for (const item of value) {
					if (item && typeof item === 'object' && typeof (item as { href?: unknown }).href === 'string') {
						(item as { href: string }).href = linker.href((item as { href: string }).href);
					}
				}
			}
		}
	};
	const walk = (list: Block[]) => {
		for (const block of list) {
			localize(block.props);
			for (const device of ['tablet', 'mobile'] as const) {
				const variant = block.responsive?.[device]?.props;
				if (variant) localize(variant);
			}
			if (block.children) walk(block.children);
		}
	};
	const copy = structuredClone(blocks);
	walk(copy);
	return copy;
}

function translateBlocksFor(blocks: Block[] | undefined, lookup: TranslationLookup, linker: Linker): Block[] {
	return localizeBlockLinks(translateBlocks(blocks ?? [], lookup), linker);
}

/** Page dans la langue servie : titre, référencement, blocs du brouillon et de la version en ligne. */
export async function localizePage(db: D1Like, page: Page, lang: string, linker: Linker, options: { blocksOnly?: boolean } = {}): Promise<Page> {
	const lookup = lookupOf(await readTranslations(db, { siteId: page.site_id, type: 'page', id: page.id }, lang));
	// Page bâtie sur un gabarit (fiche d'article, d'œuvre) : son titre vient du contenu affiché,
	// déjà traduit ; seul le texte des blocs du gabarit l'est ici.
	const fields = options.blocksOnly
		? { title: page.title, seo: page.seo }
		: {
				title: translateField('title', page.title, lookup) ?? page.title,
				seo: {
					...page.seo,
					title: translateField('seo.title', page.seo?.title, lookup) ?? undefined,
					description: translateField('seo.description', page.seo?.description, lookup) ?? undefined
				}
			};
	return {
		...page,
		...fields,
		content: page.content ? { ...page.content, blocks: translateBlocksFor(page.content.blocks, lookup, linker) } : page.content,
		published_content: page.published_content
			? { ...page.published_content, blocks: translateBlocksFor(page.published_content.blocks, lookup, linker) }
			: page.published_content
	};
}

/** Réglages publics du site dans la langue servie : slogan, titre et description par défaut. */
export async function localizeSite(db: D1Like, site: Site, lang: string): Promise<Site> {
	const lookup = lookupOf(await readTranslations(db, { siteId: site.id, type: 'site', id: site.id }, lang));
	const settings = site.settings ?? {};
	const seo = site.seo_defaults ?? {};
	return {
		...site,
		settings: { ...settings, tagline: translateField('tagline', settings.tagline, lookup) ?? settings.tagline },
		seo_defaults: {
			...seo,
			title: translateField('seo.title', seo.title, lookup) ?? seo.title,
			description: translateField('seo.description', seo.description, lookup) ?? seo.description
		}
	};
}

/** Menus d'en-tête et de pied de page dans la langue servie, liens compris. */
export async function localizeMenus(
	db: D1Like,
	siteId: string,
	menus: { primary: MenuItem[]; footer: MenuItem[]; legal?: MenuItem[] },
	lang: string,
	linker: Linker
) {
	const { results } = await db
		.prepare("SELECT id, slug FROM menus WHERE site_id = ?1 AND slug IN ('primary', 'footer', 'legal')")
		.bind(siteId)
		.all<{ id: string; slug: 'primary' | 'footer' | 'legal' }>();
	const ids = new Map((results ?? []).map((row) => [row.slug, row.id]));
	const found = await readManyTranslations(db, siteId, 'menu', [...ids.values()], lang);
	const relink = (items: MenuItem[]): MenuItem[] =>
		items.map((item) => ({ ...item, url: linker.href(item.url), children: item.children ? relink(item.children) : item.children }));
	const one = (slug: 'primary' | 'footer' | 'legal') => {
		const items = menus[slug] ?? [];
		const id = ids.get(slug);
		return relink(id ? translateMenu(items, lookupOf(found.get(id))) : items);
	};
	return { primary: one('primary'), footer: one('footer'), legal: one('legal') };
}

/** Articles d'une liste dans la langue servie : titre, résumé, adresse. */
export async function localizePosts<T extends PublicPost>(db: D1Like, siteId: string, posts: T[], lang: string, linker: Linker): Promise<T[]> {
	const found = await readManyTranslations(db, siteId, 'post', posts.map((post) => post.id), lang);
	return posts.map((post) => {
		const lookup = lookupOf(found.get(post.id));
		const excerpt = found.get(post.id)?.get('f:excerpt');
		return {
			...post,
			title: translateField('title', post.title, lookup) ?? post.title,
			// Résumé traduit : le chapô s'il l'a été ; sinon celui d'origine, faute de mieux.
			summary: excerpt?.value || post.summary,
			url: linker.href(post.url)
		};
	});
}

/** Article complet dans la langue servie, corps compris. */
export async function localizePost(db: D1Like, siteId: string, post: PublicPostDetail, lang: string, linker: Linker): Promise<PublicPostDetail> {
	const map = await readTranslations(db, { siteId, type: 'post', id: post.id }, lang);
	const lookup = lookupOf(map);
	const [listed] = await localizePosts(db, siteId, [post], lang, linker);
	return { ...post, ...listed, contentDoc: post.contentDoc ? translateRich(post.contentDoc, lookup) : post.contentDoc };
}

export interface Alternate {
	lang: string;
	href: string;
}

/** Même contenu dans chaque langue du site, à partir de son adresse dans la langue principale. */
export function alternatesOf(mainPath: string, linkers: Map<string, Linker>): Alternate[] {
	return [...linkers.values()].map((linker) => ({ lang: linker.lang, href: linker.href(mainPath) }));
}
