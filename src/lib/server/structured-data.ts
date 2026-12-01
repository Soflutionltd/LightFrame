/**
 * LIGHTFRAME — Nœuds JSON-LD propres à chaque page : fil d'Ariane, personne, œuvre.
 * Calculés au chargement, car ils dépendent d'autres pages (parents, profil de l'artiste).
 */
import type { DatabaseAdapter, PublicArtworkDetail } from '#lib/db/types.js';
import type { Page, Site } from '#lib/types/index.js';
import type { JsonLdNode } from '#lib/utils/json-ld.js';
import { BLOG_PATH, postUrlPath, type PublicPostDetail } from '#lib/utils/blog.js';

interface Crumb {
	name: string;
	url: string;
}

function absoluteUrl(origin: string, value: string | null | undefined): string | undefined {
	if (!value) return undefined;
	try {
		return new URL(value, origin).href;
	} catch {
		return undefined;
	}
}

function breadcrumbNode(pageUrl: string, crumbs: Crumb[]): JsonLdNode {
	return {
		'@type': 'BreadcrumbList',
		'@id': `${pageUrl}#breadcrumb`,
		itemListElement: crumbs.map((crumb, index) => ({
			'@type': 'ListItem',
			position: index + 1,
			name: crumb.name,
			item: crumb.url
		}))
	};
}

async function publishedPageAt(db: DatabaseAdapter, siteId: string, slug: string): Promise<Page | null> {
	for (const candidate of [slug, `/${slug}`]) {
		const page = await db.getPageBySlug(siteId, candidate);
		if (page) return page.status === 'published' ? page : null;
	}
	return null;
}

/** Fil d'Ariane depuis les segments de l'adresse ; un parent sans page publiée est sauté. */
async function crumbsFor(
	db: DatabaseAdapter,
	site: Site,
	origin: string,
	segments: string[],
	last: Crumb
): Promise<Crumb[]> {
	const crumbs: Crumb[] = [{ name: site.name, url: `${origin}/` }];
	for (let depth = 1; depth < segments.length; depth++) {
		const slug = segments.slice(0, depth).join('/');
		const parent = await publishedPageAt(db, site.id, slug);
		if (parent) crumbs.push({ name: parent.title, url: `${origin}/${slug}` });
	}
	crumbs.push(last);
	return crumbs;
}

export async function pageStructuredData(
	db: DatabaseAdapter,
	site: Site,
	page: Page,
	origin: string
): Promise<JsonLdNode[]> {
	if (page.is_homepage) return [];
	const segments = page.slug.split('/').filter(Boolean);
	if (segments.length === 0) return [];
	const url = `${origin}/${segments.join('/')}`;

	const nodes: JsonLdNode[] = [
		breadcrumbNode(url, await crumbsFor(db, site, origin, segments, { name: page.title, url }))
	];
	if (page.seo?.schema_type === 'person') {
		const image = absoluteUrl(origin, page.seo.image);
		nodes.push({
			'@type': 'Person',
			'@id': `${url}#person`,
			name: page.title,
			url,
			...(page.seo.description ? { description: page.seo.description } : {}),
			...(image ? { image } : {})
		});
	}
	return nodes;
}

function normalizedName(value: string): string {
	return value.trim().toLocaleLowerCase('fr');
}

export async function artworkStructuredData(
	db: DatabaseAdapter,
	site: Site,
	artwork: PublicArtworkDetail,
	origin: string
): Promise<JsonLdNode[]> {
	const url = `${origin}/oeuvres/${encodeURIComponent(artwork.slug || artwork.id)}`;
	const image = absoluteUrl(origin, artwork.image);

	let creator: JsonLdNode | undefined;
	if (artwork.artist) {
		const pages = await db.getPages(site.id);
		const artistPage = pages.find(
			(page) =>
				page.status === 'published' &&
				page.seo?.schema_type === 'person' &&
				normalizedName(page.title) === normalizedName(artwork.artist)
		);
		const artistUrl = artistPage
			? `${origin}/${artistPage.slug.split('/').filter(Boolean).join('/')}`
			: undefined;
		creator = artistUrl
			? { '@type': 'Person', '@id': `${artistUrl}#person`, name: artwork.artist, url: artistUrl }
			: { '@type': 'Person', name: artwork.artist };
	}

	// Le prix n'est déclaré que s'il est affiché sur la fiche (œuvre en vente, prix renseigné).
	const offer =
		artwork.status === 'published' && artwork.price != null
			? {
					'@type': 'Offer',
					price: artwork.price,
					priceCurrency: artwork.currency || 'EUR',
					availability: 'https://schema.org/InStock',
					url
				}
			: undefined;

	const visualArtwork: JsonLdNode = {
		'@type': 'VisualArtwork',
		'@id': `${url}#artwork`,
		name: artwork.title,
		url,
		...(creator ? { creator } : {}),
		...(/^\d{4}$/.test(artwork.year?.trim() ?? '') ? { dateCreated: artwork.year.trim() } : {}),
		...(artwork.medium ? { artMedium: artwork.medium } : {}),
		...(artwork.description ? { description: artwork.description } : {}),
		...(image ? { image } : {}),
		...(offer ? { offers: offer } : {})
	};

	const crumbs = await crumbsFor(db, site, origin, ['oeuvres', artwork.slug || artwork.id], {
		name: artwork.title,
		url
	});
	return [visualArtwork, breadcrumbNode(url, crumbs)];
}

/** Fil d'Ariane et article (BlogPosting) d'une fiche `/blog/<slug>`. */
export function postStructuredData(site: Pick<Site, 'name'>, post: PublicPostDetail, origin: string): JsonLdNode[] {
	const url = `${origin}${postUrlPath(post.slug)}`;
	const image = absoluteUrl(origin, post.image);
	return [
		breadcrumbNode(url, [
			{ name: site.name, url: `${origin}/` },
			{ name: 'Blog', url: `${origin}${BLOG_PATH}` },
			{ name: post.title, url }
		]),
		{
			'@type': 'BlogPosting',
			'@id': `${url}#article`,
			headline: post.title,
			url,
			datePublished: post.dateIso,
			dateModified: post.updatedAt,
			mainEntityOfPage: { '@id': `${url}#webpage` },
			publisher: { '@type': 'Organization', name: site.name },
			...(post.summary ? { description: post.summary } : {}),
			...(image ? { image } : {}),
			...(post.category ? { articleSection: post.category } : {}),
			...(post.tags.length ? { keywords: post.tags.join(', ') } : {})
		}
	];
}
