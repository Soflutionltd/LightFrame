/**
 * LIGHTFRAME — Chargement serveur d'un site publié.
 *
 * Centralise la résolution du « site primaire » d'une instance mono-site
 * (self-host) et le chargement site + page, réutilisé par le routing racine.
 */
import { env } from 'cloudflare:workers';
import { error, redirect } from '@sveltejs/kit';
import { getServerD1, getServerDb, hasD1 } from '#lib/db/server.js';
import type { Block, Page, Site, SiteTemplateParts, TemplatePart } from '#lib/types/index.js';
import { listReusableComponentsMap } from './reusable-components.js';
import type { PublicArtwork } from '#lib/db/types.js';
import type { Menu, MenuItem } from '#lib/types/content.js';
import type { JsonLdNode } from '#lib/utils/json-ld.js';
import { pageStructuredData } from './structured-data';
import { sitePublishedArtworks } from './extensions';
import { applyMediaAlt, mediaAltLookup, type MediaAltLookup } from '#lib/utils/media-alt.js';
import type { ImageManifest } from '#lib/utils/responsive-image.js';
import { readSiteImages } from './site-images.js';
import { resolveSiteSettings } from '#lib/utils/site-settings.js';
import { publicPageContent } from '#lib/utils/page-content.js';
import { blogListCount, type BlogPaging, type PublicPost } from '#lib/utils/blog.js';
import { listPublishedPosts } from './blog';
import { loadPageCollections } from './collections.js';
import type { PublicCollectionData } from '#lib/utils/collections.js';
import { isSiteMember } from './site-access';
import {
	alternatesOf,
	findTranslatedPageId,
	loadLinkers,
	localizeMenus,
	localizePage,
	localizePosts,
	localizeSite,
	requestLang,
	type Alternate,
	type Linker,
	type PublicLang
} from './content-i18n/public.js';
import { readSlugs } from './content-i18n/store.js';

export type { PublicArtwork };

/** Menus affichés par l'en-tête et le pied de page du site (vides = non affichés). */
export interface SiteMenus {
	primary: MenuItem[];
	footer: MenuItem[];
	/** Liens de la barre du bas du pied de page (mentions, confidentialité…). */
	legal?: MenuItem[];
}

export interface SitePageData {
	site: Site;
	page: Page;
	artworks: PublicArtwork[];
	menus: SiteMenus;
	/** Zones globales éditables (header, footer, overlay) ; `null` = gabarit par défaut. */
	templateParts: SiteTemplateParts;
	structuredData: JsonLdNode[];
	/** Articles des blocs BlogList de la page (vide s'il n'y en a pas). */
	posts: PublicPost[];
	/** Collections référencées par les blocs CollectionGrid de la page (vide s'il n'y en a pas). */
	collections: Record<string, PublicCollectionData>;
	/** Composants synchronisés réutilisables du site, indexés par slug. */
	reusableComponents: Record<string, Block[]>;
	/** Pagination de la liste, seulement sur `/blog`. */
	blogPaging: BlogPaging | null;
	editable: boolean;
	pageId: string;
	/** Rendu des brouillons (voir `#lib/server/preview.js`). */
	preview: boolean;
	/** Dimensions et tailles réduites des images citées par la page, lues par les blocs. */
	images: ImageManifest;
	/** Langue servie, préfixe de ses adresses et même page dans les autres langues du site. */
	i18n: { lang: string; main: string; prefix: string; alternates: Alternate[] };
}

/** Site avec les styles en ligne, ou les brouillons en aperçu. */
export function liveSite(site: Site, preview: boolean): Site {
	if (preview || !site.published_global_styles) return site;
	return { ...site, global_styles: site.published_global_styles };
}

function isTruthy(v: unknown): boolean {
	return v === '1' || v === 'true' || v === true;
}

/** True si cette instance est dédiée à servir un site à la racine (vs vitrine produit). */
export function isSiteInstance(): boolean {
	return Boolean(env.SITE_SLUG?.trim()) || isTruthy(env.SITE_MODE);
}

/** Normalise un segment de chemin (retire les slashes de bord). */
export function pathKeyFromParam(pathParam: string | undefined): string {
	if (!pathParam) return '';
	return pathParam.replace(/^\/+|\/+$/g, '');
}

/**
 * Résout le site servi à la racine de cette instance (mode site).
 *
 * Le mode site est **opt-in** par variable d'instance, pour que l'instance
 * « produit » (vitrine LightFrame) garde sa landing à `/` même si des sites
 * existent en base :
 *   1. `SITE_SLUG` défini → ce site précis ;
 *   2. `SITE_MODE` vrai   → le site le plus ancien (mono-site auto) ;
 *   3. sinon              → `null` (mode produit / landing).
 */
export async function resolvePrimarySite(): Promise<Site | null> {
	const envSlug = env.SITE_SLUG?.trim();
	const siteMode = isTruthy(env.SITE_MODE);
	if (!envSlug && !siteMode) return null;
	if (!hasD1()) return null;
	const db = getServerDb();
	if (envSlug) return db.getSiteBySlug(envSlug, true);
	return db.getPrimarySite();
}

/**
 * Site primaire pour l’admin CMS (mono-site).
 * Contrairement au public, on accepte un site non publié (brouillon / setup).
 */
export async function resolveAdminPrimarySite(
): Promise<Site | null> {
	const envSlug = env.SITE_SLUG?.trim();
	const siteMode = isTruthy(env.SITE_MODE);
	if (!envSlug && !siteMode) return null;
	if (!hasD1()) return null;
	const db = getServerDb();
	if (envSlug) return db.getSiteBySlug(envSlug, false);
	return db.getPrimarySite();
}

/** Menus `primary` (en-tête), `footer` (pied de page) et `legal` (barre du bas) du site. */
export async function loadSiteMenus(
	siteId: string,
	preview = false
): Promise<SiteMenus> {
	const db = getServerDb();
	const [primary, footer, legal] = await Promise.all([
		db.getMenuBySlug(siteId, 'primary'),
		db.getMenuBySlug(siteId, 'footer'),
		db.getMenuBySlug(siteId, 'legal')
	]);
	const itemsOf = (menu: Menu | null) =>
		menu ? (preview ? menu.items : (menu.published_items ?? menu.items)) : [];
	return { primary: itemsOf(primary), footer: itemsOf(footer), legal: itemsOf(legal) };
}

/** Textes alternatifs saisis dans la médiathèque du site, ou `null` s'il n'y en a aucun. */
export async function loadMediaAlt(siteId: string): Promise<MediaAltLookup | null> {
	const d1 = getServerD1();
	if (!d1) return null;
	const { results } = await d1
		.prepare("SELECT url, alt_text FROM media WHERE site_id = ? AND alt_text <> ''")
		.bind(siteId)
		.all<{ url: string; alt_text: string }>();
	return results?.length ? mediaAltLookup(results) : null;
}

/** Dimensions et tailles réduites des images que citent `data`, lues dans la médiathèque du site. */
export async function siteImages(siteId: string, data: unknown): Promise<ImageManifest> {
	const d1 = getServerD1();
	return d1 ? readSiteImages(d1, siteId, data) : {};
}

/** Images des blocs sans texte alternatif : reprise de celui de la médiathèque. */
export function withMediaAlt(page: Page, lookup: MediaAltLookup | null): Page {
	if (!lookup) return page;
	return {
		...page,
		content: { ...page.content, blocks: applyMediaAlt(page.content?.blocks ?? [], lookup) },
		published_content: page.published_content
			? { ...page.published_content, blocks: applyMediaAlt(page.published_content.blocks ?? [], lookup) }
			: page.published_content
	};
}

/** Charge le contenu public (site + page + œuvres) ou lève une 404. En aperçu : brouillons. */
export async function loadSiteAndPage(
	locals: App.Locals,
	site: Site,
	pathKey: string,
	origin: string,
	preview = false
): Promise<SitePageData> {
	const db = getServerDb();
	const d1 = getServerD1();
	const pl = requestLang(site, locals);
	let pageRow: Page | null = null;
	if (pathKey === '' || pathKey === '/') {
		pageRow = await db.getHomepage(site.id);
	} else if (pl.secondary && d1) {
		// Adresse traduite d'abord (/en/about), puis celle d'origine, qui renvoie vers la traduite.
		const translatedId = await findTranslatedPageId(d1, site.id, pl.lang, pathKey);
		const translated = translatedId ? await db.getPage(translatedId) : null;
		if (translated && translated.site_id === site.id) {
			pageRow = translated;
		} else {
			pageRow = (await db.getPageBySlug(site.id, pathKey)) ?? (await db.getPageBySlug(site.id, `/${pathKey}`));
			const slug = pageRow ? (await readSlugs(d1, site.id, 'page', pl.lang)).get(pageRow.id) : undefined;
			if (slug && slug.replace(/^\/+|\/+$/g, '') !== pathKey.replace(/^\/+|\/+$/g, '')) throw redirect(301, `${pl.prefix}/${slug}`);
		}
	} else {
		const candidates = [...new Set([pathKey, pathKey.startsWith('/') ? pathKey : `/${pathKey}`])];
		for (const candidate of candidates) {
			pageRow = await db.getPageBySlug(site.id, candidate);
			if (pageRow) break;
		}
	}

	if (!pageRow || (pageRow.status !== 'published' && !preview)) {
		throw error(404, 'Page introuvable');
	}
	return loadSitePage(locals, site, pageRow, origin, { preview });
}

/** Page sans son brouillon : le contenu envoyé au navigateur est celui en ligne. */
export function withoutDraft(page: Page): Page {
	// Ni brouillon ni date de mise en ligne programmée : rien de ce qui n'est pas publié.
	return { ...page, content: publicPageContent(page), publish_at: null };
}

/** Adresse d'une page dans la langue principale. */
function mainPathOf(page: Page): string {
	return page.is_homepage ? '/' : `/${page.slug.replace(/^\/+|\/+$/g, '')}`;
}

/** Articles affichés par la page : les plus récents, ou une page de la liste sur `/blog`. */
async function loadPagePosts(
	site: Site,
	page: Page,
	preview: boolean,
	blogPage: number | undefined
): Promise<{ posts: PublicPost[]; blogPaging: BlogPaging | null }> {
	const d1 = getServerD1();
	const wanted = blogListCount((preview ? page.content : publicPageContent(page)).blocks ?? []);
	if (!d1 || wanted === 0) return { posts: [], blogPaging: null };

	const settings = resolveSiteSettings(site.settings);
	if (blogPage === undefined) {
		const { posts } = await listPublishedPosts(d1, site.id, settings, { limit: wanted, offset: 0 });
		return { posts, blogPaging: null };
	}
	const perPage = settings.postsPerPage;
	const { posts, total } = await listPublishedPosts(d1, site.id, settings, {
		limit: perPage,
		offset: (blogPage - 1) * perPage
	});
	const pageCount = Math.max(1, Math.ceil(total / perPage));
	if (blogPage > pageCount) throw error(404, 'Page introuvable');
	return { posts, blogPaging: { page: blogPage, pageCount, total } };
}

/** Résout les blocs publics (ou brouillons en aperçu) de chaque Template Part du site. */
function resolveTemplateParts(
	parts: TemplatePart[],
	preview: boolean,
	altLookup: MediaAltLookup | null
): SiteTemplateParts {
	const out: SiteTemplateParts = { header: null, footer: null, overlay: null };
	for (const part of parts) {
		const raw = preview
			? part.content?.blocks
			: part.status === 'published'
				? (part.published_content?.blocks ?? part.content?.blocks)
				: null;
		if (!raw || raw.length === 0) continue;
		out[part.area] = altLookup ? applyMediaAlt(raw, altLookup) : raw;
	}
	return out;
}

/**
 * Rendu public d'une page déjà résolue, réelle ou synthétique (liste du blog, fiche d'article).
 * `structuredData` remplace le fil d'Ariane calculé depuis l'adresse de la page.
 */
export async function loadSitePage(
	locals: App.Locals,
	site: Site,
	pageRow: Page,
	origin: string,
	options: { preview: boolean; blogPage?: number; structuredData?: JsonLdNode[]; mainPath?: string; linkers?: Map<string, Linker>; synthetic?: boolean }
): Promise<SitePageData> {
	const db = getServerDb();
	const d1 = getServerD1();
	const { preview } = options;
	const pl: PublicLang = requestLang(site, locals);
	locals.siteLang = pl.lang;
	const linkers = options.linkers ?? (d1 && pl.languages.length > 1 ? await loadLinkers(d1, site.id, pl) : new Map<string, Linker>());
	const pageBlocks = (preview ? pageRow.content : publicPageContent(pageRow)).blocks ?? [];
	const [artworks, menus, structuredData, altLookup, blog, collections, rawParts, reusableComponents] = await Promise.all([
		sitePublishedArtworks(db, site),
		loadSiteMenus(site.id, preview),
		options.structuredData ?? pageStructuredData(db, site, pageRow, origin),
		loadMediaAlt(site.id),
		loadPagePosts(site, pageRow, preview, options.blogPage),
		loadPageCollections(db, site.id, pageBlocks, preview),
		db.getTemplateParts(site.id),
		d1 ? listReusableComponentsMap(d1, site.id) : Promise.resolve({})
	]);

	// Le brouillon ne quitte le serveur qu'en aperçu ou pour un membre du site (édition directe).
	const editable = hasD1() && !pl.secondary && (await isSiteMember(locals, site));
	let shownSite = liveSite(site, preview);
	let shownPage = withMediaAlt(preview || editable ? pageRow : withoutDraft(pageRow), altLookup);
	const templateParts = resolveTemplateParts(rawParts, preview, altLookup);
	let shownMenus = menus;
	let shownPosts = blog.posts;
	const linker = linkers.get(pl.lang);
	if (pl.secondary && d1 && linker) {
		[shownSite, shownPage, shownMenus, shownPosts] = await Promise.all([
			localizeSite(d1, shownSite, pl.lang),
			localizePage(d1, shownPage, pl.lang, linker, { blocksOnly: options.synthetic }),
			localizeMenus(d1, site.id, menus, pl.lang, linker),
			localizePosts(d1, site.id, blog.posts, pl.lang, linker)
		]);
	}
	const images = await siteImages(site.id, { site: shownSite, page: shownPage, templateParts, artworks, posts: shownPosts, collections });
	return {
		site: shownSite,
		page: shownPage,
		artworks,
		menus: shownMenus,
		templateParts,
		structuredData,
		posts: shownPosts,
		collections,
		reusableComponents,
		blogPaging: blog.blogPaging,
		images,
		// L'édition directe sur la page ne vaut que pour la langue principale et pour un membre du site.
		editable,
		pageId: pageRow.id,
		preview,
		i18n: { lang: pl.lang, main: pl.main, prefix: pl.prefix, alternates: alternatesOf(options.mainPath ?? mainPathOf(pageRow), linkers) }
	};
}
