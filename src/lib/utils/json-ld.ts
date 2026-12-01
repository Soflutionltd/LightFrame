/**
 * LIGHTFRAME — Données structurées schema.org (JSON-LD) des pages publiques.
 */

import type { Site } from '#lib/types/index.js';
import type { PageSchemaType } from '#lib/types/page.js';

export type JsonLdNode = Record<string, unknown>;

interface JsonLdInput {
	site: Pick<Site, 'name' | 'seo_defaults' | 'favicon_url'>;
	origin: string;
	isHomepage: boolean;
	title: string;
	description: string;
	url: string;
	image?: string;
	schemaType?: PageSchemaType;
	/** Nœuds calculés par le serveur : fil d'Ariane, œuvre, personne. */
	extra?: JsonLdNode[];
}

const WEB_PAGE_TYPES: Record<PageSchemaType, string> = {
	person: 'ProfilePage',
	about: 'AboutPage',
	contact: 'ContactPage'
};

/** WebSite + Organization sur l'accueil, WebPage ailleurs, plus les nœuds fournis par la page. */
export function buildJsonLd(input: JsonLdInput): JsonLdNode {
	const websiteId = `${input.origin}/#website`;
	const organizationId = `${input.origin}/#organization`;
	const extra = input.extra ?? [];

	const webPage: JsonLdNode = {
		'@type': input.schemaType ? WEB_PAGE_TYPES[input.schemaType] : 'WebPage',
		'@id': `${input.url}#webpage`,
		url: input.url,
		name: input.title,
		...(input.description ? { description: input.description } : {}),
		...(input.image ? { primaryImageOfPage: { '@type': 'ImageObject', url: input.image } } : {}),
		isPartOf: { '@id': websiteId },
		...(extra.some((node) => node['@type'] === 'BreadcrumbList')
			? { breadcrumb: { '@id': `${input.url}#breadcrumb` } }
			: {}),
		...(input.schemaType === 'person' ? { mainEntity: { '@id': `${input.url}#person` } } : {})
	};

	const nodes: JsonLdNode[] = input.isHomepage
		? [
				{
					'@type': 'WebSite',
					'@id': websiteId,
					url: `${input.origin}/`,
					name: input.site.name,
					publisher: { '@id': organizationId }
				},
				{
					'@type': 'Organization',
					'@id': organizationId,
					name: input.site.name,
					url: `${input.origin}/`,
					...(input.site.favicon_url ? { logo: input.site.favicon_url } : {})
				},
				webPage
			]
		: [webPage];

	if (nodes.length === 1 && extra.length === 0) {
		return { '@context': 'https://schema.org', ...webPage };
	}
	return { '@context': 'https://schema.org', '@graph': [...nodes, ...extra] };
}

/** Contenu d'une balise `<script type="application/ld+json">` : `<` échappé, elle ne peut pas être refermée. */
export function serializeJsonLd(data: unknown): string {
	return JSON.stringify(data).replace(/</g, '\\u003c');
}
