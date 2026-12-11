/**
 * LIGHTFRAME — Built-in core CMS AI tools enabled by default in the LightFrame AI bar.
 *
 * Portable across Cloudflare Workers and Node/VPS (uses only `DatabaseAdapter` / `D1Like`,
 * no direct `cloudflare:workers` imports) and enforces site RBAC (`ctx.role`) on every write.
 */
import type { ExtensionAiTool } from '#lib/extensions/ai-tools.js';
import type { MenuItem } from '#lib/types/content.js';
import { roleAtLeast } from '#lib/utils/site-roles.js';

function slugify(raw: string): string {
	return (
		raw
			.normalize('NFD')
			.replace(/[\u0300-\u036f]/g, '')
			.toLowerCase()
			.replace(/[^a-z0-9]+/g, '-')
			.replace(/^-+|-+$/g, '')
			.slice(0, 120) || 'item'
	);
}

function sanitizeMenuItems(raw: unknown): MenuItem[] {
	if (!Array.isArray(raw)) return [];
	const out: MenuItem[] = [];
	for (const entry of raw.slice(0, 40)) {
		if (!entry || typeof entry !== 'object' || Array.isArray(entry)) continue;
		const item = entry as Record<string, unknown>;
		const label = typeof item.label === 'string' ? item.label.trim().slice(0, 100) : '';
		const url = typeof item.url === 'string' ? item.url.trim().slice(0, 300) : '';
		if (!label || !url) continue;
		if (/^(?:javascript|vbscript|data):/i.test(url)) continue;
		const children = Array.isArray(item.children) ? sanitizeMenuItems(item.children) : undefined;
		out.push({
			id: typeof item.id === 'string' && item.id.trim() ? item.id.trim().slice(0, 64) : crypto.randomUUID(),
			label,
			url,
			...(children && children.length > 0 ? { children } : {})
		});
	}
	return out;
}

export const CMS_AI_TOOLS: readonly ExtensionAiTool[] = [
	{
		definition: {
			name: 'cms_get_site_info',
			description: 'Read current LightFrame site metadata (name, slug, custom domain, active extensions, SEO defaults).',
			inputSchema: { type: 'object', properties: {} },
			mutating: false
		},
		async execute(_args, ctx) {
			const site = await ctx.db.getSite(ctx.siteId);
			if (!site) return { ok: false, error: 'Site introuvable.' };
			return {
				ok: true,
				data: {
					id: site.id,
					name: site.name,
					slug: site.slug,
					custom_domain: site.custom_domain ?? null,
					is_published: site.is_published,
					extensions: site.extensions,
					seo_defaults: site.seo_defaults ?? null
				}
			};
		}
	},
	{
		definition: {
			name: 'cms_update_site_info',
			description: 'Update site name or default SEO metadata. Requires admin role.',
			inputSchema: {
				type: 'object',
				properties: {
					name: { type: 'string' },
					seoTitle: { type: 'string' },
					seoDescription: { type: 'string' }
				}
			},
			mutating: true
		},
		async execute(args, ctx) {
			if (!roleAtLeast(ctx.role, 'admin')) {
				return { ok: false, error: 'Admin role required to update site settings.' };
			}
			const site = await ctx.db.getSite(ctx.siteId);
			if (!site) return { ok: false, error: 'Site introuvable.' };
			const name = typeof args.name === 'string' && args.name.trim() ? args.name.trim().slice(0, 120) : undefined;
			const nextSeo = { ...(site.seo_defaults ?? {}) };
			let seoChanged = false;
			if (typeof args.seoTitle === 'string') {
				nextSeo.title = args.seoTitle.trim().slice(0, 200);
				seoChanged = true;
			}
			if (typeof args.seoDescription === 'string') {
				nextSeo.description = args.seoDescription.trim().slice(0, 500);
				seoChanged = true;
			}
			await ctx.db.updateSite(ctx.siteId, {
				...(name ? { name } : {}),
				...(seoChanged ? { seo_defaults: nextSeo } : {})
			});
			return { ok: true, data: { updated: true }, refreshHint: 'reload' };
		}
	},
	{
		definition: {
			name: 'cms_list_pages',
			description: 'List all pages of the current LightFrame site (id, title, slug, status, homepage flag).',
			inputSchema: { type: 'object', properties: {} },
			mutating: false
		},
		async execute(_args, ctx) {
			const pages = await ctx.db.getPages(ctx.siteId);
			return {
				ok: true,
				data: pages.slice(0, 80).map((p) => ({
					id: p.id,
					title: p.title,
					slug: p.slug,
					status: p.status,
					is_homepage: p.is_homepage,
					seo: p.seo ?? null
				}))
			};
		}
	},
	{
		definition: {
			name: 'cms_create_page',
			description: 'Create a new draft page in the site. Requires editor role.',
			inputSchema: {
				type: 'object',
				properties: {
					title: { type: 'string' },
					slug: { type: 'string' },
					seoTitle: { type: 'string' },
					seoDescription: { type: 'string' }
				},
				required: ['title']
			},
			mutating: true
		},
		async execute(args, ctx) {
			if (!roleAtLeast(ctx.role, 'editor')) {
				return { ok: false, error: 'Editor role required to create pages.' };
			}
			const title = typeof args.title === 'string' ? args.title.trim().slice(0, 160) : '';
			if (!title) return { ok: false, error: 'Missing page title.' };
			const slug = slugify(typeof args.slug === 'string' && args.slug.trim() ? args.slug : title);
			const seo =
				typeof args.seoTitle === 'string' || typeof args.seoDescription === 'string'
					? {
							...(typeof args.seoTitle === 'string' ? { title: args.seoTitle.trim().slice(0, 200) } : {}),
							...(typeof args.seoDescription === 'string'
								? { description: args.seoDescription.trim().slice(0, 500) }
								: {})
						}
					: undefined;
			const created = await ctx.db.createPage({
				site_id: ctx.siteId,
				title,
				slug,
				status: 'draft',
				...(seo ? { seo } : {})
			});
			return { ok: true, data: { id: created.id, title: created.title, slug: created.slug }, refreshHint: 'reload' };
		}
	},
	{
		definition: {
			name: 'cms_update_page',
			description: 'Update an existing page title, slug, status or SEO metadata. Requires editor role.',
			inputSchema: {
				type: 'object',
				properties: {
					id: { type: 'string' },
					title: { type: 'string' },
					slug: { type: 'string' },
					status: { type: 'string', enum: ['draft', 'published'] },
					seoTitle: { type: 'string' },
					seoDescription: { type: 'string' }
				},
				required: ['id']
			},
			mutating: true
		},
		async execute(args, ctx) {
			if (!roleAtLeast(ctx.role, 'editor')) {
				return { ok: false, error: 'Editor role required to update pages.' };
			}
			const id = typeof args.id === 'string' ? args.id.trim() : '';
			if (!id) return { ok: false, error: 'Missing page id.' };
			const existing = await ctx.db.getPage(id);
			if (!existing || existing.site_id !== ctx.siteId) {
				return { ok: false, error: 'Page introuvable.' };
			}
			const seo =
				typeof args.seoTitle === 'string' || typeof args.seoDescription === 'string'
					? {
							...(existing.seo ?? {}),
							...(typeof args.seoTitle === 'string' ? { title: args.seoTitle.trim().slice(0, 200) } : {}),
							...(typeof args.seoDescription === 'string'
								? { description: args.seoDescription.trim().slice(0, 500) }
								: {})
						}
					: undefined;
			const updated = await ctx.db.updatePage(id, {
				...(typeof args.title === 'string' && args.title.trim() ? { title: args.title.trim().slice(0, 160) } : {}),
				...(typeof args.slug === 'string' && args.slug.trim() ? { slug: slugify(args.slug) } : {}),
				...(args.status === 'draft' || args.status === 'published' ? { status: args.status } : {}),
				...(seo ? { seo } : {})
			});
			return { ok: true, data: { id: updated.id, title: updated.title, slug: updated.slug }, refreshHint: 'reload' };
		}
	},
	{
		definition: {
			name: 'cms_list_posts',
			description: 'List blog posts of the site (id, title, slug, status, category, excerpt).',
			inputSchema: {
				type: 'object',
				properties: {
					status: { type: 'string', enum: ['draft', 'published'] }
				}
			},
			mutating: false
		},
		async execute(args, ctx) {
			const status = args.status === 'draft' || args.status === 'published' ? args.status : undefined;
			const posts = await ctx.db.getPosts(ctx.siteId, status);
			return {
				ok: true,
				data: posts.slice(0, 60).map((p) => ({
					id: p.id,
					title: p.title,
					slug: p.slug,
					status: p.status,
					category: p.category ?? null,
					excerpt: p.excerpt ?? ''
				}))
			};
		}
	},
	{
		definition: {
			name: 'cms_save_post',
			description: 'Create or update a blog post (omit id to create a new draft; pass id to update).',
			inputSchema: {
				type: 'object',
				properties: {
					id: { type: 'string' },
					title: { type: 'string' },
					slug: { type: 'string' },
					content: { type: 'string' },
					excerpt: { type: 'string' },
					category: { type: 'string' },
					status: { type: 'string', enum: ['draft', 'published'] }
				},
				required: ['title']
			},
			mutating: true
		},
		async execute(args, ctx) {
			const status = args.status === 'published' ? 'published' : 'draft';
			if (status === 'published' && !roleAtLeast(ctx.role, 'editor')) {
				return { ok: false, error: 'Editor role required to publish posts.' };
			}
			const title = typeof args.title === 'string' ? args.title.trim().slice(0, 200) : '';
			if (!title) return { ok: false, error: 'Missing post title.' };
			const id = typeof args.id === 'string' && args.id.trim() ? args.id.trim() : null;
			const slug = slugify(typeof args.slug === 'string' && args.slug.trim() ? args.slug : title);
			if (id) {
				const existing = await ctx.db.getPost(id);
				if (!existing || existing.site_id !== ctx.siteId) {
					return { ok: false, error: 'Article introuvable.' };
				}
				if (existing.status === 'published' && !roleAtLeast(ctx.role, 'editor')) {
					return { ok: false, error: 'Editor role required to modify published posts.' };
				}
				const updated = await ctx.db.updatePost(id, {
					title,
					...(typeof args.slug === 'string' && args.slug.trim() ? { slug } : {}),
					...(typeof args.content === 'string' ? { content: args.content } : {}),
					...(typeof args.excerpt === 'string' ? { excerpt: args.excerpt.slice(0, 500) } : {}),
					...(typeof args.category === 'string' ? { category: args.category.trim().slice(0, 80) } : {}),
					...(args.status === 'draft' || args.status === 'published' ? { status } : {})
				});
				return { ok: true, data: { id: updated.id, title: updated.title, status: updated.status }, refreshHint: 'reload' };
			}
			const created = await ctx.db.createPost({
				site_id: ctx.siteId,
				title,
				slug,
				content: typeof args.content === 'string' ? args.content : '',
				excerpt: typeof args.excerpt === 'string' ? args.excerpt.slice(0, 500) : '',
				category: typeof args.category === 'string' ? args.category.trim().slice(0, 80) : undefined,
				status
			});
			return { ok: true, data: { id: created.id, title: created.title, slug: created.slug }, refreshHint: 'reload' };
		}
	},
	{
		definition: {
			name: 'cms_list_collections',
			description: 'List custom data collections defined on this site (id, name, slug, fields).',
			inputSchema: { type: 'object', properties: {} },
			mutating: false
		},
		async execute(_args, ctx) {
			const collections = await ctx.db.getCollections(ctx.siteId);
			return {
				ok: true,
				data: collections.map((c) => ({
					id: c.id,
					name: c.name,
					slug: c.slug,
					description: c.description ?? '',
					fields: c.fields
				}))
			};
		}
	},
	{
		definition: {
			name: 'cms_list_collection_items',
			description: 'List items inside a custom collection by collectionId or collectionSlug.',
			inputSchema: {
				type: 'object',
				properties: {
					collectionId: { type: 'string' },
					collectionSlug: { type: 'string' }
				}
			},
			mutating: false
		},
		async execute(args, ctx) {
			const colId = typeof args.collectionId === 'string' && args.collectionId.trim() ? args.collectionId.trim() : null;
			const colSlug =
				typeof args.collectionSlug === 'string' && args.collectionSlug.trim() ? args.collectionSlug.trim() : null;
			const collection = colId
				? await ctx.db.getCollection(colId)
				: colSlug
					? await ctx.db.getCollectionBySlug(ctx.siteId, colSlug)
					: null;
			if (!collection || collection.site_id !== ctx.siteId) {
				return { ok: false, error: 'Collection introuvable.' };
			}
			const items = await ctx.db.getCollectionItems(collection.id);
			return {
				ok: true,
				data: {
					collection: { id: collection.id, name: collection.name, slug: collection.slug },
					items: items.slice(0, 60).map((it) => ({ id: it.id, status: it.status, data: it.data }))
				}
			};
		}
	},
	{
		definition: {
			name: 'cms_save_collection_item',
			description: 'Create or update an item inside a custom collection. Requires editor role.',
			inputSchema: {
				type: 'object',
				properties: {
					collectionId: { type: 'string' },
					itemId: { type: 'string' },
					data: { type: 'object' },
					status: { type: 'string', enum: ['draft', 'published'] }
				},
				required: ['collectionId', 'data']
			},
			mutating: true
		},
		async execute(args, ctx) {
			if (!roleAtLeast(ctx.role, 'editor')) {
				return { ok: false, error: 'Editor role required to edit collection items.' };
			}
			const collectionId = typeof args.collectionId === 'string' ? args.collectionId.trim() : '';
			const collection = collectionId ? await ctx.db.getCollection(collectionId) : null;
			if (!collection || collection.site_id !== ctx.siteId) {
				return { ok: false, error: 'Collection introuvable.' };
			}
			const itemData =
				args.data && typeof args.data === 'object' && !Array.isArray(args.data)
					? (args.data as Record<string, unknown>)
					: null;
			if (!itemData) return { ok: false, error: 'Missing item data object.' };
			const status = args.status === 'published' ? 'published' : 'draft';
			const itemId = typeof args.itemId === 'string' && args.itemId.trim() ? args.itemId.trim() : null;
			if (itemId) {
				const existingItems = await ctx.db.getCollectionItems(collection.id);
				if (!existingItems.some((it) => it.id === itemId)) {
					return { ok: false, error: 'Élément introuvable dans cette collection.' };
				}
				await ctx.db.updateCollectionItem(itemId, itemData, status);
				return { ok: true, data: { id: itemId, updated: true }, refreshHint: 'reload' };
			}
			const created = await ctx.db.createCollectionItem(collection.id, itemData, status);
			return { ok: true, data: { id: created.id, created: true }, refreshHint: 'reload' };
		}
	},
	{
		definition: {
			name: 'cms_list_menus',
			description: 'List navigation menus (primary header, footer, custom) and their items.',
			inputSchema: { type: 'object', properties: {} },
			mutating: false
		},
		async execute(_args, ctx) {
			const menus = await ctx.db.getMenus(ctx.siteId);
			return {
				ok: true,
				data: menus.map((menu) => ({ id: menu.id, name: menu.name, slug: menu.slug, items: menu.items }))
			};
		}
	},
	{
		definition: {
			name: 'cms_update_menu',
			description: 'Replace the items of an existing navigation menu (draft). Requires editor role.',
			inputSchema: {
				type: 'object',
				properties: {
					menuId: { type: 'string' },
					items: {
						type: 'array',
						items: {
							type: 'object',
							properties: {
								label: { type: 'string' },
								url: { type: 'string' }
							},
							required: ['label', 'url']
						}
					}
				},
				required: ['menuId', 'items']
			},
			mutating: true
		},
		async execute(args, ctx) {
			if (!roleAtLeast(ctx.role, 'editor')) {
				return { ok: false, error: 'Editor role required to update menus.' };
			}
			const menuId = typeof args.menuId === 'string' ? args.menuId.trim() : '';
			const menu = menuId ? await ctx.db.getMenu(menuId) : null;
			if (!menu || menu.site_id !== ctx.siteId) {
				return { ok: false, error: 'Menu introuvable.' };
			}
			const items = sanitizeMenuItems(args.items);
			await ctx.db.updateMenu(menu.id, items);
			return { ok: true, data: { id: menu.id, itemCount: items.length }, refreshHint: 'reload' };
		}
	}
];
