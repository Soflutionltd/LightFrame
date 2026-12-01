/**
 * LIGHTFRAME — Public page for a single artist: all their artworks.
 */
import { error } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';
import { isSupabaseConfigured } from '#lib/supabase/client.js';
import { getServerDb, hasD1 } from '#lib/db/server.js';
import type { Site } from '#lib/types/index.js';
import { isPublicArtwork, requireExtension } from '#lib/server/extensions.js';
import { liveSite } from '#lib/server/site-loader.js';
import { defaultDemoArtworks } from '#lib/utils/demo-artworks.js';

const MOCK_SITE: Site = {
	id: '00000000-0000-4000-8000-000000000001',
	user_id: '00000000-0000-4000-8000-000000000000',
	name: 'Demo Studio',
	slug: 'demo',
	global_styles: {},
	settings: {},
	extensions: ['gallery'],
	seo_defaults: { title: 'Demo Studio', description: 'Galerie de démonstration', image: '' },
	is_published: true,
	published_at: new Date().toISOString(),
	created_at: new Date().toISOString(),
	updated_at: new Date().toISOString()
};

export const load: PageServerLoad = async ({ params }) => {
	const slug = params.slug;
	const artist = decodeURIComponent(params.artist);

	if (!hasD1() && !isSupabaseConfigured) {
		const site = { ...MOCK_SITE, slug };
		const artworks = defaultDemoArtworks(site.id).filter((a) => a.artist === artist);
		if (artworks.length === 0) throw error(404, 'Artist not found');
		return { site, artist, artworks };
	}

	const db = getServerDb();
	const site = await db.getSiteBySlug(slug, true);
	if (!site) throw error(404, 'Site not found');
	requireExtension(site, 'gallery');

	const artworks = (await db.getArtworks(site.id))
		.filter((a) => isPublicArtwork(a) && a.artist === artist)
		.sort((x, y) => y.updated_at.localeCompare(x.updated_at));
	if (artworks.length === 0) throw error(404, 'Artist not found');

	return { site: liveSite(site, false), artist, artworks };
};
