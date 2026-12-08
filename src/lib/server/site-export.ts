/**
 * LIGHTFRAME — Export JSON d'un site : tout le contenu et les réglages, pour sauvegarde ou migration.
 *
 * Exclus volontairement : demandes des visiteurs (données personnelles), membres et invitations,
 * statistiques, journaux de sécurité, clés d'API, clé IndexNow, historique des versions de page.
 * Les médias sont décrits par leur adresse ; les fichiers eux-mêmes restent sur R2.
 */

import type { D1Like } from '#lib/db/d1-adapter.js';
import { parseExtensions } from '#lib/extensions/index.js';
import { extensionExportSections } from '#lib/extensions/server.js';

export const EXPORT_FORMAT = 'lightframe-site';
export const EXPORT_VERSION = 1;

type Row = Record<string, unknown>;

const SECTIONS = {
	pages: {
		sql: `SELECT id, title, slug, content, seo, is_homepage, status, created_at, updated_at
			FROM pages WHERE site_id = ? ORDER BY is_homepage DESC, slug`,
		json: ['content', 'seo'],
		booleans: ['is_homepage']
	},
	posts: {
		sql: `SELECT id, title, slug, content, excerpt, featured_image, category, tags, author_id, status,
				published_at, created_at, updated_at
			FROM posts WHERE site_id = ? ORDER BY COALESCE(published_at, updated_at) DESC, id`,
		json: ['tags'],
		booleans: []
	},
	artworks: {
		sql: `SELECT id, title, slug, artist, year, medium, dimensions, price, currency, description,
				featured_image, status, sort_order, published_at, created_at, updated_at
			FROM artworks WHERE site_id = ? ORDER BY sort_order IS NULL, sort_order, created_at`,
		json: [],
		booleans: []
	},
	collections: {
		sql: `SELECT id, name, slug, description, fields, created_at, updated_at
			FROM collections WHERE site_id = ? ORDER BY name`,
		json: ['fields'],
		booleans: []
	},
	collectionItems: {
		sql: `SELECT i.id, i.collection_id, i.data, i.status, i.created_at, i.updated_at
			FROM collection_items i JOIN collections c ON c.id = i.collection_id
			WHERE c.site_id = ? ORDER BY i.created_at`,
		json: ['data'],
		booleans: []
	},
	menus: {
		sql: `SELECT id, name, slug, items, published_items, created_at, updated_at
			FROM menus WHERE site_id = ? ORDER BY name`,
		json: ['items', 'published_items'],
		booleans: []
	},
	media: {
		sql: `SELECT id, filename, original_name, url, type, size, dimensions, variants, alt_text, folder_id, created_at
			FROM media WHERE site_id = ? ORDER BY created_at`,
		json: ['dimensions', 'variants'],
		booleans: []
	},
	mediaFolders: {
		sql: `SELECT id, parent_id, name, created_at FROM media_folders WHERE site_id = ? ORDER BY created_at`,
		json: [],
		booleans: []
	},
	redirects: {
		sql: `SELECT from_path, to_path, status_code, source, created_at
			FROM redirects WHERE site_id = ? ORDER BY from_path`,
		json: [],
		booleans: []
	}
} as const;

export type ExportSection = Exclude<keyof typeof SECTIONS, 'collectionItems' | 'mediaFolders'>;

/** Sections exportables quand toutes les extensions du registre sont actives (tests, UI par défaut). */
export const EXPORT_SECTIONS: readonly ExportSection[] = extensionExportSections(['gallery', 'shop', 'appstats']);

/** Une colonne JSON illisible est exportée telle quelle, en texte, plutôt que perdue. */
function parseJsonColumn(value: unknown): unknown {
	if (typeof value !== 'string') return value;
	try {
		return JSON.parse(value);
	} catch {
		return value;
	}
}

function shapeRow(row: Row, json: readonly string[], booleans: readonly string[]): Row {
	const shaped: Row = { ...row };
	for (const key of json) shaped[key] = parseJsonColumn(row[key]);
	for (const key of booleans) shaped[key] = row[key] === 1;
	return shaped;
}

async function readSection(db: D1Like, siteId: string, name: keyof typeof SECTIONS): Promise<Row[]> {
	const { sql, json, booleans } = SECTIONS[name];
	const { results } = await db.prepare(sql).bind(siteId).all<Row>();
	if (!results) throw new Error(`Lecture impossible de la table « ${name} » pour l'export.`);
	return results.map((row) => shapeRow(row, json, booleans));
}

async function siteExportSections(db: D1Like, siteId: string): Promise<ExportSection[]> {
	const row = await db.prepare('SELECT extensions FROM sites WHERE id = ?').bind(siteId).first<{ extensions: string | null }>();
	try {
		return extensionExportSections(parseExtensions(row?.extensions ? JSON.parse(row.extensions) : []));
	} catch {
		return extensionExportSections([]);
	}
}

export async function countExportSections(db: D1Like, siteId: string): Promise<Record<ExportSection, number>> {
	const sections = await siteExportSections(db, siteId);
	const counts = await Promise.all(
		sections.map((name) =>
			db.prepare(`SELECT COUNT(*) AS total FROM (${SECTIONS[name].sql})`).bind(siteId).first<{ total: number }>()
		)
	);
	return Object.fromEntries(sections.map((name, index) => [name, counts[index]?.total ?? 0])) as Record<
		ExportSection,
		number
	>;
}

export async function buildSiteExport(db: D1Like, siteId: string, now: Date) {
	const site = await db
		.prepare(
			`SELECT id, name, slug, custom_domain, favicon_url, global_styles, published_global_styles,
				seo_defaults, settings, extensions, sidebar_hidden_extensions, linked_screens, is_published, published_at, created_at, updated_at
			FROM sites WHERE id = ?`
		)
		.bind(siteId)
		.first<Row>();
	if (!site) throw new Error(`Site ${siteId} introuvable pour l'export.`);

	const sections = extensionExportSections(
		parseExtensions(typeof site.extensions === 'string' ? JSON.parse(site.extensions) : site.extensions ?? [])
	);
	const include = (name: ExportSection) => sections.includes(name);

	const [pages, posts, artworks, collections, collectionItems, menus, media, mediaFolders, redirects] = await Promise.all([
		readSection(db, siteId, 'pages'),
		include('posts') ? readSection(db, siteId, 'posts') : Promise.resolve([]),
		include('artworks') ? readSection(db, siteId, 'artworks') : Promise.resolve([]),
		include('collections') ? readSection(db, siteId, 'collections') : Promise.resolve([]),
		include('collections') ? readSection(db, siteId, 'collectionItems') : Promise.resolve([]),
		include('menus') ? readSection(db, siteId, 'menus') : Promise.resolve([]),
		include('media') ? readSection(db, siteId, 'media') : Promise.resolve([]),
		include('media') ? readSection(db, siteId, 'mediaFolders') : Promise.resolve([]),
		include('redirects') ? readSection(db, siteId, 'redirects') : Promise.resolve([])
	]);

	return {
		format: EXPORT_FORMAT,
		version: EXPORT_VERSION,
		exportedAt: now.toISOString(),
		site: shapeRow(
			site,
			['global_styles', 'published_global_styles', 'seo_defaults', 'settings', 'extensions', 'sidebar_hidden_extensions', 'linked_screens'],
			['is_published']
		),
		pages,
		posts,
		artworks,
		collections: collections.map((collection) => ({
			...collection,
			items: collectionItems
				.filter((item) => item.collection_id === collection.id)
				.map((item) => ({ id: item.id, data: item.data, status: item.status, created_at: item.created_at, updated_at: item.updated_at }))
		})),
		menus,
		media,
		media_folders: mediaFolders,
		redirects
	};
}

export function exportFilename(slug: string, now: Date): string {
	const safeSlug = slug.replace(/[^a-z0-9-]+/gi, '-').replace(/^-+|-+$/g, '') || 'site';
	return `lightframe-${safeSlug}-${now.toISOString().slice(0, 10)}.json`;
}
