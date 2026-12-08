/**
 * LIGHTFRAME — Published site: load published site + page (public)
 */
import { error } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';
import { getServerDb, hasD1 } from '#lib/db/server.js';
import { liveSite, withoutDraft } from '#lib/server/site-loader.js';
import { isSiteMember } from '#lib/server/site-access.js';
import type { Page } from '#lib/types/index.js';
import type { Site } from '#lib/types/index.js';
import { sitePublishedArtworks } from '#lib/server/extensions.js';
import { loadPageCollections } from '#lib/server/collections.js';

function pathKeyFromParams(pathParam: string | undefined): string {
	if (pathParam === undefined || pathParam === '') return '';
	return pathParam.replace(/^\/+|\/+$/g, '');
}

const MOCK_SITE: Site = {
	id: '00000000-0000-4000-8000-000000000001',
	user_id: '00000000-0000-4000-8000-000000000000',
	name: 'Demo Studio',
	slug: 'demo',
	global_styles: {},
	settings: {},
	extensions: ['gallery'],
	sidebar_hidden_extensions: [],
	linked_screens: [],
	seo_defaults: {
		title: 'Demo Studio',
		description: 'Site de démonstration Lightframe',
		image: 'https://images.unsplash.com/photo-1618005182384-a83a8bd57fbe?w=1200&h=630&fit=crop'
	},
	is_published: true,
	published_at: new Date().toISOString(),
	created_at: new Date().toISOString(),
	updated_at: new Date().toISOString()
};

const MOCK_PAGE: Page = {
	id: '00000000-0000-4000-8000-000000000002',
	site_id: MOCK_SITE.id,
	title: 'Accueil',
	slug: '',
	content: {
		blocks: [
			{
				id: 'b1',
				component: 'Hero',
				props: {
					title: 'Bienvenue',
					subtitle: 'Mode démo — branche une base D1 pour du contenu réel.',
					buttonText: 'Découvrir',
					buttonLink: '#',
					backgroundImage: ''
				},
				styles: {
					padding: '80px 40px',
					textAlign: 'center',
					backgroundColor: '#18181b',
					color: '#fafafa'
				}
			},
			{
				id: 'b2',
				component: 'Heading',
				props: { text: 'Un site publié', level: 'h2' },
				styles: { fontSize: '28px', fontWeight: '700', marginBottom: '12px', color: '#18181b' }
			},
			{
				id: 'b3',
				component: 'Text',
				props: {
					content:
						'Ce rendu utilise des données fictives tant qu\'aucune base D1 n\'est branchée.'
				},
				styles: { fontSize: '16px', lineHeight: '1.7', color: '#52525b' }
			}
		]
	},
	seo: {
		title: 'Demo Studio',
		description: 'Site de démonstration Lightframe',
		image: MOCK_SITE.seo_defaults.image
	},
	is_homepage: true,
	status: 'published',
	created_at: new Date().toISOString(),
	updated_at: new Date().toISOString()
};

export const load: PageServerLoad = async ({ params, locals }) => {
	const slug = params.slug;
	const pathKey = pathKeyFromParams(params.path);

	// Dev pur (sans D1) → contenu de démonstration
	if (!hasD1()) {
		const site = { ...MOCK_SITE, slug };
		if (pathKey !== '' && pathKey !== '/') {
			throw error(404, 'Page not found');
		}
		const page = { ...MOCK_PAGE, site_id: site.id };
		return { site, page, artworks: [], editable: false, pageId: page.id };
	}

	const db = getServerDb();

	const site = await db.getSiteBySlug(slug, true);
	if (!site) {
		throw error(404, 'Site not found');
	}

	let pageRow: Page | null = null;

	if (pathKey === '' || pathKey === '/') {
		pageRow = await db.getHomepage(site.id);
	} else {
		const slugCandidates = [pathKey, pathKey.startsWith('/') ? pathKey : `/${pathKey}`];
		for (const candidate of [...new Set(slugCandidates)]) {
			pageRow = await db.getPageBySlug(site.id, candidate);
			if (pageRow) break;
		}
	}

	// La page doit exister et être publiée pour être visible publiquement
	if (!pageRow || pageRow.status !== 'published') {
		throw error(404, 'Page not found');
	}

	// Édition directe seulement pour un membre du site ; les autres ne reçoivent pas le brouillon.
	const editable = hasD1() && (await isSiteMember(locals, site));
	const shownPage = editable ? pageRow : withoutDraft(pageRow);
	const [artworks, collections] = await Promise.all([
		sitePublishedArtworks(db, site),
		loadPageCollections(db, site.id, shownPage.content?.blocks ?? [], false)
	]);

	return { site: liveSite(site, false), page: shownPage, artworks, collections, editable, pageId: pageRow.id };
};
