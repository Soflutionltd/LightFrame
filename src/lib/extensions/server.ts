/**
 * LIGHTFRAME — Server-side extension hooks (sitemap, cache, export, SEO audit, media usage).
 */
import type { DatabaseAdapter, PublicArtwork } from '#lib/db/types.js';
import type { Artwork } from '#lib/types/content.js';
import type { Site } from '#lib/types/index.js';
import type { SitemapEntry } from '#lib/server/seo.js';
import type { MediaUsageKind } from '#lib/server/media-usage.js';
import type { ExportSection } from '#lib/server/site-export.js';
import type { ExtensionId } from './index.js';
import type { ExtensionAiTool } from './ai-tools.js';
import { galleryServerModule } from './gallery/server.js';
import { shopServerModule } from './shop/server.js';
import { appstatsServerModule } from './appstats/server.js';

export interface ExtensionServerModule {
	/** Generic public data loader for custom extension widgets / SSR pages. */
	loadPublicData?(db: DatabaseAdapter, siteId: string): Promise<Record<string, unknown>>;
	publishedArtworks?(db: DatabaseAdapter, siteId: string): Promise<PublicArtwork[]>;
	auditArtworks?(db: DatabaseAdapter, siteId: string): Promise<Artwork[]>;
	dashboardArtworks?(db: DatabaseAdapter, siteId: string): Promise<Artwork[]>;
	sitemapEntries?(artworks: PublicArtwork[]): SitemapEntry[];
	mediaUsageSources(): ReadonlyArray<{ kind: MediaUsageKind; sql: string }>;
	publicCacheTables(): readonly string[];
	exportSections(): readonly ExportSection[];
	/** Optional AI tools contributed by this extension to the floating Extension AI Bar. */
	aiTools?(): readonly ExtensionAiTool[];
}

const SERVER_BY_ID: Record<ExtensionId, ExtensionServerModule> = {
	gallery: galleryServerModule,
	shop: shopServerModule,
	appstats: appstatsServerModule
};

export function registeredServerExtensionIds(): ExtensionId[] {
	return Object.keys(SERVER_BY_ID) as ExtensionId[];
}

/** Returns AI tools contributed by a specific active built-in extension. */
export function extensionAiTools(id: ExtensionId, active: readonly ExtensionId[]): readonly ExtensionAiTool[] {
	if (!active.includes(id)) return [];
	return SERVER_BY_ID[id]?.aiTools?.() ?? [];
}

/** Returns AI tools contributed by all active built-in extensions (prioritizing `primaryId` if provided). */
export function allExtensionAiTools(
	active: readonly ExtensionId[],
	primaryId?: ExtensionId
): readonly ExtensionAiTool[] {
	const ordered = primaryId && active.includes(primaryId)
		? [primaryId, ...active.filter((id) => id !== primaryId)]
		: active;
	return ordered.flatMap((id) => SERVER_BY_ID[id]?.aiTools?.() ?? []);
}

function activeModules(active: readonly ExtensionId[]): ExtensionServerModule[] {
	return active.map((id) => SERVER_BY_ID[id]).filter((module): module is ExtensionServerModule => module !== undefined);
}

/** Loads generic public data contributed by all active extensions (keyed by extension id). */
export async function extensionPublicData(
	db: DatabaseAdapter,
	site: Pick<Site, 'id' | 'extensions'>
): Promise<Record<string, unknown>> {
	const out: Record<string, unknown> = {};
	await Promise.all(
		site.extensions.map(async (id) => {
			const module = SERVER_BY_ID[id];
			if (typeof module?.loadPublicData === 'function') {
				out[id] = await module.loadPublicData(db, site.id);
			}
		})
	);
	return out;
}

export async function extensionPublishedArtworks(
	db: DatabaseAdapter,
	site: Pick<Site, 'id' | 'extensions'>
): Promise<PublicArtwork[]> {
	const artworks = await Promise.all(
		activeModules(site.extensions)
			.filter((module): module is ExtensionServerModule & { publishedArtworks: NonNullable<ExtensionServerModule['publishedArtworks']> } =>
				typeof module.publishedArtworks === 'function'
			)
			.map((module) => module.publishedArtworks(db, site.id))
	);
	return artworks.flat();
}

export async function extensionAuditArtworks(
	db: DatabaseAdapter,
	site: Pick<Site, 'id' | 'extensions'>
): Promise<Artwork[]> {
	const lists = await Promise.all(
		activeModules(site.extensions)
			.filter((module): module is ExtensionServerModule & { auditArtworks: NonNullable<ExtensionServerModule['auditArtworks']> } =>
				typeof module.auditArtworks === 'function'
			)
			.map((module) => module.auditArtworks(db, site.id))
	);
	return lists.flat();
}

export async function extensionDashboardArtworks(
	db: DatabaseAdapter,
	siteId: string,
	active: readonly ExtensionId[]
): Promise<Artwork[]> {
	const lists = await Promise.all(
		activeModules(active)
			.filter((module): module is ExtensionServerModule & { dashboardArtworks: NonNullable<ExtensionServerModule['dashboardArtworks']> } =>
				typeof module.dashboardArtworks === 'function'
			)
			.map((module) => module.dashboardArtworks(db, siteId))
	);
	return lists.flat();
}

export function extensionSitemapEntries(active: readonly ExtensionId[], artworks: PublicArtwork[]): SitemapEntry[] {
	const out: SitemapEntry[] = [];
	for (const module of activeModules(active)) {
		if (module.sitemapEntries) out.push(...module.sitemapEntries(artworks));
	}
	return out;
}

const CORE_MEDIA_USAGE_SOURCES: ReadonlyArray<{ kind: MediaUsageKind; sql: string }> = [
	{ kind: 'page', sql: `SELECT title, COALESCE(content, '') || ' ' || COALESCE(published_content, '') || ' ' || COALESCE(seo, '') AS body FROM pages WHERE site_id = ?` },
	{
		kind: 'post',
		sql: `SELECT title, COALESCE(featured_image, '') || ' ' || COALESCE(content, '') || ' ' || COALESCE(content_doc, '') || ' ' || COALESCE(draft, '') || ' ' || COALESCE(excerpt, '') AS body FROM posts WHERE site_id = ?`
	},
	{
		kind: 'collection',
		sql: `SELECT c.name AS title, COALESCE(i.data, '') AS body FROM collection_items i JOIN collections c ON c.id = i.collection_id WHERE c.site_id = ?`
	},
	{ kind: 'collection', sql: `SELECT name AS title, COALESCE(fields, '') || ' ' || COALESCE(description, '') AS body FROM collections WHERE site_id = ?` },
	{ kind: 'menu', sql: `SELECT name AS title, COALESCE(items, '') || ' ' || COALESCE(published_items, '') AS body FROM menus WHERE site_id = ?` },
	{ kind: 'site', sql: `SELECT title, COALESCE(content, '') || ' ' || COALESCE(published_content, '') AS body FROM template_parts WHERE site_id = ?` },
	{
		kind: 'site',
		sql: `SELECT name AS title, COALESCE(favicon_url, '') || ' ' || COALESCE(global_styles, '') || ' ' || COALESCE(published_global_styles, '') || ' ' || COALESCE(seo_defaults, '') || ' ' || COALESCE(settings, '') AS body FROM sites WHERE id = ?`
	}
];

export function extensionMediaUsageSources(active: readonly ExtensionId[]) {
	return [...CORE_MEDIA_USAGE_SOURCES, ...activeModules(active).flatMap((module) => module.mediaUsageSources())];
}

const CORE_PUBLIC_CACHE_TABLES = [
	'pages',
	'posts',
	'menus',
	'template_parts',
	'sites',
	'media',
	'site_seo',
	'content_translations',
	'translation_slugs',
	'redirects',
	'site_domains',
	'collections',
	'collection_items'
] as const;

/** Tables whose writes can change what a visitor sees on a cached HTML page (all registered extensions). */
export function extensionPublicCacheTables(): ReadonlySet<string> {
	const tables = new Set<string>(CORE_PUBLIC_CACHE_TABLES);
	for (const module of Object.values(SERVER_BY_ID)) {
		if (!module) continue;
		for (const table of module.publicCacheTables()) tables.add(table);
	}
	return tables;
}

const CORE_EXPORT_SECTIONS: ExportSection[] = ['pages', 'posts', 'collections', 'menus', 'media', 'redirects'];

const EXPORT_ORDER: ExportSection[] = ['pages', 'posts', 'artworks', 'collections', 'menus', 'media', 'redirects'];

export function extensionExportSections(active: readonly ExtensionId[]): ExportSection[] {
	const names = new Set<ExportSection>(CORE_EXPORT_SECTIONS);
	for (const module of activeModules(active)) {
		for (const section of module.exportSections()) names.add(section);
	}
	return EXPORT_ORDER.filter((section) => names.has(section));
}