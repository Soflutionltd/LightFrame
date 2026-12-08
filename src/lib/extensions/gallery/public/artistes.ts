/**
 * LIGHTFRAME — Public artists routes (`/sites/[slug]/artistes/...`), gallery extension.
 */
import { error } from '@sveltejs/kit';
import type { RequestEvent } from '@sveltejs/kit';
import { getServerDb, hasD1 } from '#lib/db/server.js';
import type { Site } from '#lib/types/index.js';
import { requireExtension } from '#lib/server/extensions.js';
import { isPublicArtwork } from '../server.js';
import { liveSite } from '#lib/server/site-loader.js';
import type { Artwork } from '#lib/types/content.js';
import { defaultDemoArtworks } from '#lib/utils/demo-artworks.js';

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
	for (const artwork of artworks) {
		const name = (artwork.artist ?? '').trim();
		if (!name) continue;
		const entry = map.get(name) ?? { name, count: 0, cover: '' };
		entry.count += 1;
		if (!entry.cover && artwork.featured_image) entry.cover = artwork.featured_image;
		map.set(name, entry);
	}
	return [...map.values()].sort((x, y) => x.name.localeCompare(y.name));
}

export async function loadPublicArtistsIndex(event: RequestEvent) {
	const slug = event.params.slug!;

	if (!hasD1()) {
		const site = { ...MOCK_SITE, slug };
		return { site, artists: summarize(defaultDemoArtworks(site.id)) };
	}

	const db = getServerDb();
	const site = await db.getSiteBySlug(slug, true);
	if (!site) throw error(404, 'Site not found');
	requireExtension(site, 'gallery');

	const artworks = (await db.getArtworks(site.id)).filter(isPublicArtwork);
	return { site: liveSite(site, false), artists: summarize(artworks) };
}

export async function loadPublicArtistDetail(event: RequestEvent) {
	const slug = event.params.slug!;
	const artist = decodeURIComponent(event.params.artist!);

	if (!hasD1()) {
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
}