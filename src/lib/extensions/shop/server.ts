/**
 * LIGHTFRAME — Shop extension server hooks (media usage, public cache invalidation, AI tools).
 */
import type { MediaUsageKind } from '#lib/server/media-usage.js';
import type { ExtensionServerModule } from '#lib/extensions/server.js';
import type { ExtensionAiTool } from '#lib/extensions/ai-tools.js';
import { getProduct, listProducts, saveProduct } from '#lib/server/shop/store.js';
import { roleAtLeast } from '#lib/utils/site-roles.js';

const MEDIA_USAGE_SOURCES: ReadonlyArray<{ kind: MediaUsageKind; sql: string }> = [
	{
		kind: 'product',
		sql: `SELECT title, COALESCE(images, '') || ' ' || COALESCE(description, '') AS body FROM products WHERE site_id = ?`
	}
];

function slugifyProduct(input: string): string {
	return input
		.normalize('NFD')
		.replace(/[\u0300-\u036f]/g, '')
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, '-')
		.replace(/^-+|-+$/g, '')
		.slice(0, 80) || 'product';
}

const SHOP_AI_TOOLS: readonly ExtensionAiTool[] = [
	{
		definition: {
			name: 'shop_list_products',
			description: 'List products in the site shop, optionally filtered by status or search query.',
			inputSchema: {
				type: 'object',
				properties: {
					query: { type: 'string', description: 'Optional substring to match in title or slug.' },
					status: { type: 'string', enum: ['draft', 'published'] },
					limit: { type: 'integer', minimum: 1, maximum: 50 }
				}
			},
			mutating: false
		},
		async execute(args, ctx) {
			const rows = await listProducts(ctx.d1, ctx.siteId, false);
			const query = typeof args.query === 'string' ? args.query.trim().toLowerCase() : '';
			const status = args.status === 'draft' || args.status === 'published' ? args.status : null;
			const limit = typeof args.limit === 'number' && args.limit > 0 ? Math.min(50, Math.floor(args.limit)) : 30;
			const filtered = rows
				.filter((row) => (!status || row.status === status))
				.filter((row) => !query || row.title.toLowerCase().includes(query) || row.slug.toLowerCase().includes(query))
				.slice(0, limit)
				.map((row) => ({
					id: row.id,
					title: row.title,
					slug: row.slug,
					priceCents: row.price_cents,
					stock: row.stock,
					status: row.status,
					kind: row.kind
				}));
			return { ok: true, data: { total: rows.length, items: filtered } };
		}
	},
	{
		definition: {
			name: 'shop_update_product',
			description: 'Update an existing product (title, description, priceCents, stock, status). Requires editor role.',
			inputSchema: {
				type: 'object',
				properties: {
					id: { type: 'string', description: 'Product ID returned by shop_list_products.' },
					title: { type: 'string' },
					description: { type: 'string' },
					priceCents: { type: 'integer', minimum: 0 },
					stock: { type: ['integer', 'null'], minimum: 0 },
					status: { type: 'string', enum: ['draft', 'published'] }
				},
				required: ['id']
			},
			mutating: true
		},
		async execute(args, ctx) {
			if (!roleAtLeast(ctx.role, 'editor')) {
				return { ok: false, error: 'Editor role required to update products.' };
			}
			const id = typeof args.id === 'string' ? args.id.trim() : '';
			if (!id) return { ok: false, error: 'Missing product id.' };
			const existing = await getProduct(ctx.d1, ctx.siteId, id);
			if (!existing) return { ok: false, error: 'Product not found.' };

			const parsedImages = JSON.parse(existing.images || '[]');
			const images = Array.isArray(parsedImages)
				? parsedImages.filter((item): item is string => typeof item === 'string')
				: [];

			await saveProduct(ctx.d1, ctx.siteId, existing.id, {
				title: typeof args.title === 'string' && args.title.trim() ? args.title.trim().slice(0, 160) : existing.title,
				slug: existing.slug,
				description: typeof args.description === 'string' ? args.description.slice(0, 4000) : existing.description,
				priceCents:
					typeof args.priceCents === 'number' && Number.isFinite(args.priceCents) && args.priceCents >= 0
						? Math.round(args.priceCents)
						: existing.price_cents,
				vatBps: existing.vat_bps,
				kind: existing.kind,
				stock:
					args.stock === null
						? null
						: typeof args.stock === 'number' && Number.isFinite(args.stock) && args.stock >= 0
							? Math.floor(args.stock)
							: existing.stock,
				images,
				status: args.status === 'draft' || args.status === 'published' ? args.status : existing.status
			});
			return { ok: true, data: { id: existing.id, updated: true }, refreshHint: 'reload' };
		}
	},
	{
		definition: {
			name: 'shop_create_product',
			description: 'Create a new product in the shop (draft by default). Requires editor role.',
			inputSchema: {
				type: 'object',
				properties: {
					title: { type: 'string' },
					description: { type: 'string' },
					priceCents: { type: 'integer', minimum: 0 },
					stock: { type: ['integer', 'null'], minimum: 0 },
					kind: { type: 'string', enum: ['physical', 'digital'] },
					status: { type: 'string', enum: ['draft', 'published'] }
				},
				required: ['title', 'priceCents']
			},
			mutating: true
		},
		async execute(args, ctx) {
			if (!roleAtLeast(ctx.role, 'editor')) {
				return { ok: false, error: 'Editor role required to create products.' };
			}
			const title = typeof args.title === 'string' ? args.title.trim().slice(0, 160) : '';
			if (!title) return { ok: false, error: 'Missing product title.' };
			const priceCents =
				typeof args.priceCents === 'number' && Number.isFinite(args.priceCents) && args.priceCents >= 0
					? Math.round(args.priceCents)
					: 0;
			const baseSlug = slugifyProduct(title);
			const existing = await ctx.d1
				.prepare('SELECT id FROM products WHERE site_id = ?1 AND slug = ?2')
				.bind(ctx.siteId, baseSlug)
				.first<{ id: string }>();
			const slug = existing ? `${baseSlug}-${crypto.randomUUID().slice(0, 6)}` : baseSlug;

			const createdId = await saveProduct(ctx.d1, ctx.siteId, null, {
				title,
				slug,
				description: typeof args.description === 'string' ? args.description.slice(0, 4000) : '',
				priceCents,
				vatBps: 2000,
				kind: args.kind === 'digital' ? 'digital' : 'physical',
				stock:
					typeof args.stock === 'number' && Number.isFinite(args.stock) && args.stock >= 0
						? Math.floor(args.stock)
						: null,
				images: [],
				status: args.status === 'published' ? 'published' : 'draft'
			});
			return { ok: true, data: { id: createdId, slug, title }, refreshHint: 'reload' };
		}
	}
];

export const shopServerModule: ExtensionServerModule = {
	mediaUsageSources: () => MEDIA_USAGE_SOURCES,
	publicCacheTables: () => ['products', 'shop_settings'],
	exportSections: () => [] as const,
	aiTools: () => SHOP_AI_TOOLS
};
