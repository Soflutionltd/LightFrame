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
import { parseExtensions } from '#lib/extensions/index.js';
import { extensionMediaUsageSources } from '#lib/extensions/server.js';

export type MediaUsageKind = 'page' | 'post' | 'artwork' | 'product' | 'collection' | 'menu' | 'site';

export interface MediaUse {
	kind: MediaUsageKind;
	title: string;
}

/** Usages rendus par fichier : au-delà, la liste dit seulement qu'il y en a d'autres. */
export const MAX_USES_PER_FILE = 20;


export interface UsageFile {
	id: string;
	/** Clé de stockage du fichier : `<site>/<nom>.<extension>`. */
	filename: string;
	variants?: Array<{ url: string }> | null;
}

/** Usages de chaque fichier cité, par identifiant de fichier. Un fichier absent n'est cité nulle part. */
async function mediaUsageSourcesForSite(db: D1Like, siteId: string) {
	const row = await db.prepare('SELECT extensions FROM sites WHERE id = ?').bind(siteId).first<{ extensions: string | null }>();
	let active: ReturnType<typeof parseExtensions> = [];
	try {
		active = parseExtensions(row?.extensions ? JSON.parse(row.extensions) : []);
	} catch {
		active = [];
	}
	return extensionMediaUsageSources(active);
}

export async function mediaUsage(db: D1Like, siteId: string, files: UsageFile[]): Promise<Record<string, MediaUse[]>> {
	const SOURCES = await mediaUsageSourcesForSite(db, siteId);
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
