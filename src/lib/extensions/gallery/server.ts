/**
 * LIGHTFRAME — Gallery extension server hooks, helpers and AI tools.
 */
import type { DatabaseAdapter, PublicArtwork } from '#lib/db/types.js';
import type { Artwork, ArtworkStatus } from '#lib/types/content.js';
import type { SitemapEntry } from '#lib/server/seo.js';
import type { MediaUsageKind } from '#lib/server/media-usage.js';
import type { ExtensionServerModule } from '#lib/extensions/server.js';
import type { ExtensionAiTool } from '#lib/extensions/ai-tools.js';
import { roleAtLeast } from '#lib/utils/site-roles.js';

/** Œuvre visible du public : publiée ou vendue (les brouillons restent dans l'admin). */
export function isPublicArtwork(artwork: Pick<Artwork, 'status'>): boolean {
	return artwork.status === 'published' || artwork.status === 'sold';
}

export function gallerySitemapEntries(artworks: PublicArtwork[]): SitemapEntry[] {
	const entries: SitemapEntry[] = [];
	for (const artwork of artworks) {
		if (!artwork.slug) continue;
		entries.push({ path: `/oeuvres/${encodeURIComponent(artwork.slug)}` });
	}
	return entries;
}

const MEDIA_USAGE_SOURCES: ReadonlyArray<{ kind: MediaUsageKind; sql: string }> = [
	{
		kind: 'artwork',
		sql: `SELECT title, COALESCE(featured_image, '') || ' ' || COALESCE(description, '') AS body FROM artworks WHERE site_id = ?`
	}
];

function isArtworkStatus(value: unknown): value is ArtworkStatus {
	return value === 'draft' || value === 'published' || value === 'sold';
}

const GALLERY_AI_TOOLS: readonly ExtensionAiTool[] = [
	{
		definition: {
			name: 'gallery_list_artworks',
			description: 'List artworks in the gallery, optionally filtered by status or search query.',
			inputSchema: {
				type: 'object',
				properties: {
					query: { type: 'string', description: 'Optional substring to match in title or artist.' },
					status: { type: 'string', enum: ['draft', 'published', 'sold'] },
					limit: { type: 'integer', minimum: 1, maximum: 50 }
				}
			},
			mutating: false
		},
		async execute(args, ctx) {
			const artworks = await ctx.db.getArtworks(ctx.siteId);
			const query = typeof args.query === 'string' ? args.query.trim().toLowerCase() : '';
			const status = isArtworkStatus(args.status) ? args.status : null;
			const limit = typeof args.limit === 'number' && args.limit > 0 ? Math.min(50, Math.floor(args.limit)) : 30;
			const items = artworks
				.filter((art) => !status || art.status === status)
				.filter(
					(art) =>
						!query ||
						art.title.toLowerCase().includes(query) ||
						art.artist.toLowerCase().includes(query)
				)
				.slice(0, limit)
				.map((art) => ({
					id: art.id,
					title: art.title,
					artist: art.artist,
					year: art.year ?? null,
					medium: art.medium ?? null,
					dimensions: art.dimensions ?? null,
					price: art.price ?? null,
					status: art.status
				}));
			return { ok: true, data: { total: artworks.length, items } };
		}
	},
	{
		definition: {
			name: 'gallery_update_artwork',
			description: 'Update an artwork (title, artist, year, medium, dimensions, price, description, status). Requires editor role.',
			inputSchema: {
				type: 'object',
				properties: {
					id: { type: 'string' },
					title: { type: 'string' },
					artist: { type: 'string' },
					year: { type: 'string' },
					medium: { type: 'string' },
					dimensions: { type: 'string' },
					price: { type: ['number', 'null'] },
					description: { type: 'string' },
					status: { type: 'string', enum: ['draft', 'published', 'sold'] }
				},
				required: ['id']
			},
			mutating: true
		},
		async execute(args, ctx) {
			if (!roleAtLeast(ctx.role, 'editor')) {
				return { ok: false, error: 'Editor role required to update artworks.' };
			}
			const id = typeof args.id === 'string' ? args.id.trim() : '';
			if (!id) return { ok: false, error: 'Missing artwork id.' };
			const existing = await ctx.db.getArtwork(id);
			if (!existing || existing.site_id !== ctx.siteId) {
				return { ok: false, error: 'Artwork not found.' };
			}
			const patch: Parameters<DatabaseAdapter['updateArtwork']>[1] = {};
			if (typeof args.title === 'string' && args.title.trim()) patch.title = args.title.trim().slice(0, 180);
			if (typeof args.artist === 'string') patch.artist = args.artist.trim().slice(0, 120);
			if (typeof args.year === 'string') patch.year = args.year.trim().slice(0, 30);
			if (typeof args.medium === 'string') patch.medium = args.medium.trim().slice(0, 160);
			if (typeof args.dimensions === 'string') patch.dimensions = args.dimensions.trim().slice(0, 120);
			if (args.price === null || (typeof args.price === 'number' && Number.isFinite(args.price) && args.price >= 0)) {
				patch.price = args.price;
			}
			if (typeof args.description === 'string') patch.description = args.description.slice(0, 4000);
			if (isArtworkStatus(args.status)) patch.status = args.status;

			const updated = await ctx.db.updateArtwork(existing.id, patch);
			return { ok: true, data: { id: updated.id, title: updated.title, status: updated.status }, refreshHint: 'reload' };
		}
	},
	{
		definition: {
			name: 'gallery_create_artwork',
			description: 'Create a new artwork in the gallery (draft by default). Requires editor role.',
			inputSchema: {
				type: 'object',
				properties: {
					title: { type: 'string' },
					artist: { type: 'string' },
					year: { type: 'string' },
					medium: { type: 'string' },
					dimensions: { type: 'string' },
					price: { type: ['number', 'null'] },
					description: { type: 'string' },
					status: { type: 'string', enum: ['draft', 'published', 'sold'] }
				},
				required: ['title']
			},
			mutating: true
		},
		async execute(args, ctx) {
			if (!roleAtLeast(ctx.role, 'editor')) {
				return { ok: false, error: 'Editor role required to create artworks.' };
			}
			const title = typeof args.title === 'string' ? args.title.trim().slice(0, 180) : '';
			if (!title) return { ok: false, error: 'Missing artwork title.' };
			const created = await ctx.db.createArtwork({
				site_id: ctx.siteId,
				title,
				artist: typeof args.artist === 'string' ? args.artist.trim().slice(0, 120) : '',
				year: typeof args.year === 'string' ? args.year.trim().slice(0, 30) : undefined,
				medium: typeof args.medium === 'string' ? args.medium.trim().slice(0, 160) : undefined,
				dimensions: typeof args.dimensions === 'string' ? args.dimensions.trim().slice(0, 120) : undefined,
				price:
					typeof args.price === 'number' && Number.isFinite(args.price) && args.price >= 0 ? args.price : null,
				description: typeof args.description === 'string' ? args.description.slice(0, 4000) : undefined,
				status: isArtworkStatus(args.status) ? args.status : 'draft'
			});
			return { ok: true, data: { id: created.id, title: created.title, status: created.status }, refreshHint: 'reload' };
		}
	}
];

export const galleryServerModule: ExtensionServerModule = {
	async publishedArtworks(db: DatabaseAdapter, siteId: string) {
		return db.getPublishedArtworks(siteId);
	},
	async auditArtworks(db: DatabaseAdapter, siteId: string) {
		return db.getArtworks(siteId);
	},
	async dashboardArtworks(db: DatabaseAdapter, siteId: string) {
		return db.getArtworks(siteId);
	},
	sitemapEntries: gallerySitemapEntries,
	mediaUsageSources: () => MEDIA_USAGE_SOURCES,
	publicCacheTables: () => ['artworks'],
	exportSections: () => ['artworks'] as const,
	aiTools: () => GALLERY_AI_TOOLS
};
