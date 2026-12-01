/**
 * LIGHTFRAME — Où un fichier de la médiathèque est utilisé.
 *
 * Chaque contenu du site (pages, articles, œuvres, produits, éléments de collection, réglages) est
 * relu une fois : les adresses de fichiers du site qu'il cite sont relevées, puis rapprochées des
 * fichiers de la médiathèque. Brouillon et version en ligne comptent tous les deux : supprimer un
 * fichier cité par l'un ou par l'autre casse quelque chose. Les anciennes versions gardées dans
 * l'historique ne comptent pas : restaurer une version qui citait un fichier supprimé laisse un vide.
 */
import type { D1Like } from '#lib/db/d1-adapter.js';

export type MediaUsageKind = 'page' | 'post' | 'artwork' | 'product' | 'collection' | 'menu' | 'site';

export interface MediaUse {
	kind: MediaUsageKind;
	title: string;
}

/** Usages rendus par fichier : au-delà, la liste dit seulement qu'il y en a d'autres. */
export const MAX_USES_PER_FILE = 20;

const SOURCES: Array<{ kind: MediaUsageKind; sql: string }> = [
	{ kind: 'page', sql: `SELECT title, COALESCE(content, '') || ' ' || COALESCE(published_content, '') || ' ' || COALESCE(seo, '') AS body FROM pages WHERE site_id = ?` },
	{
		kind: 'post',
		sql: `SELECT title, COALESCE(featured_image, '') || ' ' || COALESCE(content, '') || ' ' || COALESCE(content_doc, '') || ' ' || COALESCE(draft, '') || ' ' || COALESCE(excerpt, '') AS body FROM posts WHERE site_id = ?`
	},
	{ kind: 'artwork', sql: `SELECT title, COALESCE(featured_image, '') || ' ' || COALESCE(description, '') AS body FROM artworks WHERE site_id = ?` },
	{ kind: 'product', sql: `SELECT title, COALESCE(images, '') || ' ' || COALESCE(description, '') AS body FROM products WHERE site_id = ?` },
	{
		kind: 'collection',
		sql: `SELECT c.name AS title, COALESCE(i.data, '') AS body FROM collection_items i JOIN collections c ON c.id = i.collection_id WHERE c.site_id = ?`
	},
	{ kind: 'collection', sql: `SELECT name AS title, COALESCE(fields, '') || ' ' || COALESCE(description, '') AS body FROM collections WHERE site_id = ?` },
	// Un lien de menu peut mener à un document ou à une image de la médiathèque.
	{ kind: 'menu', sql: `SELECT name AS title, COALESCE(items, '') || ' ' || COALESCE(published_items, '') AS body FROM menus WHERE site_id = ?` },
	{
		kind: 'site',
		sql: `SELECT name AS title, COALESCE(favicon_url, '') || ' ' || COALESCE(global_styles, '') || ' ' || COALESCE(published_global_styles, '') || ' ' || COALESCE(seo_defaults, '') || ' ' || COALESCE(settings, '') AS body FROM sites WHERE id = ?`
	}
];

export interface UsageFile {
	id: string;
	/** Clé de stockage du fichier : `<site>/<nom>.<extension>`. */
	filename: string;
	variants?: Array<{ url: string }> | null;
}

/** Usages de chaque fichier cité, par identifiant de fichier. Un fichier absent n'est cité nulle part. */
export async function mediaUsage(db: D1Like, siteId: string, files: UsageFile[]): Promise<Record<string, MediaUse[]>> {
	// Le dossier de stockage d'un fichier est d'ordinaire celui du site, mais un contenu repris d'un
	// autre site garde le sien : les dossiers sont lus dans les fichiers, pas supposés.
	const fileOf = new Map<string, string>();
	const folders = new Set<string>();
	for (const file of files) {
		const cut = file.filename.indexOf('/');
		if (cut <= 0) continue;
		const folder = file.filename.slice(0, cut);
		folders.add(folder);
		fileOf.set(file.filename, file.id);
		// Une taille réduite citée telle quelle compte pour son image d'origine.
		for (const variant of file.variants ?? []) {
			const at = variant.url.indexOf(`${folder}/`);
			if (at >= 0) fileOf.set(variant.url.slice(at), file.id);
		}
	}
	const usage: Record<string, MediaUse[]> = {};
	if (fileOf.size === 0) return usage;
	const cited = new RegExp(`(?:${[...folders].map((folder) => folder.replace(/[^\w-]/g, '\\$&')).join('|')})/[\\w.-]+`, 'g');

	// Seuls les contenus qui citent un dossier de la médiathèque quittent la base : le reste n'a rien à dire.
	const folderList = [...folders];
	const citesFolder = folderList.map(() => 'instr(body, ?) > 0').join(' OR ');
	const needles = folderList.map((folder) => `${folder}/`);

	for (const source of SOURCES) {
		const { results } = await db
			.prepare(`SELECT title, body FROM (${source.sql}) WHERE ${citesFolder}`)
			.bind(siteId, ...needles)
			.all<{ title: string | null; body: string | null }>();
		for (const row of results ?? []) {
			const seen = new Set<string>();
			for (const match of (row.body ?? '').matchAll(cited)) {
				const id = fileOf.get(match[0]);
				if (!id || seen.has(id)) continue;
				seen.add(id);
				const uses = (usage[id] ??= []);
				const title = (row.title ?? '').trim().slice(0, 120);
				if (uses.length < MAX_USES_PER_FILE && !uses.some((use) => use.kind === source.kind && use.title === title)) {
					uses.push({ kind: source.kind, title });
				}
			}
		}
	}
	return usage;
}
