/**
 * LIGHTFRAME — Page de recherche par défaut (/search).
 *
 * Comme la liste du blog : une page publiée de slug `search` la remplace, et ses blocs
 * SiteSearch reçoivent les résultats.
 */
import { publicText } from '#lib/content-i18n/public-text.js';
import type { Block, Page, Site } from '#lib/types/index.js';

export const SEARCH_PAGE_SLUG = 'search';

/** Page de recherche quand le site n'en a pas, dans la langue servie. */
export function searchIndexPage(site: Pick<Site, 'id' | 'name'>, lang: string): Page {
	const title = publicText(lang, 'search');
	const blocks: Block[] = [
		{
			id: 'tpl-search-section',
			component: 'Section',
			props: {},
			styles: { padding: '64px 24px' },
			children: [
				{
					id: 'tpl-search-box',
					component: 'SiteSearch',
					props: { title, placeholder: '', buttonText: '' },
					styles: { maxWidth: '760px', margin: '0 auto' }
				}
			]
		}
	];
	const now = new Date().toISOString();
	return {
		id: 'search-index',
		site_id: site.id,
		title,
		slug: SEARCH_PAGE_SLUG,
		content: { blocks },
		published_content: { blocks },
		seo: { title: `${title} | ${site.name}`, noindex: true },
		is_homepage: false,
		status: 'published',
		created_at: now,
		updated_at: now
	};
}
