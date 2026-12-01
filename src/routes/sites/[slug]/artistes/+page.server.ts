/**
 * LIGHTFRAME — Public artists index for a published gallery site.
 * Lists every artist with a representative cover + artwork count.
 */
import { error } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';
import { isSupabaseConfigured } from '#lib/supabase/client.js';
import { getServerDb, hasD1 } from '#lib/db/server.js';
import type { Site } from '#lib/types/index.js';
import { isPublicArtwork, requireExtension } from '#lib/server/extensions.js';
import { liveSite } from '#lib/server/site-loader.js';
import type { Artwork } from '#lib/supabase/artworks.js';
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

export interface ArtistSummary {
	name: string;
	count: number;
	cover: string;
}

function summarize(artworks: Artwork[]): ArtistSummary[] {
	const map = new Map<string, ArtistSummary>();
	for (const a of artworks) {
		const name = (a.artist ?? '').trim();
		if (!name) continue;
		const entry = map.get(name) ?? { name, count: 0, cover: '' };
		entry.count += 1;
		if (!entry.cover && a.featured_image) entry.cover = a.featured_image;
		map.set(name, entry);
	}
	return [...map.values()].sort((x, y) => x.name.localeCompare(y.name));
}

export const load: PageServerLoad = async ({ params }) => {
	const slug = params.slug;

	if (!hasD1() && !isSupabaseConfigured) {
		const site = { ...MOCK_SITE, slug };
		return { site, artists: summarize(defaultDemoArtworks(site.id)) };
	}

	const db = getServerDb();
	const site = await db.getSiteBySlug(slug, true);
	if (!site) throw error(404, 'Site not found');
	requireExtension(site, 'gallery');

	const artworks = (await db.getArtworks(site.id)).filter(isPublicArtwork);
	return { site: liveSite(site, false), artists: summarize(artworks) };
};
