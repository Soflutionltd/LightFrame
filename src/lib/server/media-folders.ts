/**
 * LIGHTFRAME — Dossiers de la médiathèque.
 *
 * Un dossier est un classement : ranger un fichier ne change ni son adresse ni sa clé de
 * stockage. Supprimer un dossier ne supprime rien d'autre que lui : ses fichiers et ses
 * sous-dossiers remontent d'un niveau.
 */
import type { D1Like } from '#lib/db/d1-adapter.js';

export const MAX_FOLDER_NAME = 80;
export const MAX_FOLDERS_PER_SITE = 500;
/** Profondeur maximale : dossier, sous-dossier, et ainsi de suite. */
export const MAX_FOLDER_DEPTH = 5;
/** Fichiers rangés en une seule demande. */
export const MAX_MOVED_AT_ONCE = 200;

export interface MediaFolder {
	id: string;
	parentId: string | null;
	name: string;
}

export type FolderRefusalReason = 'name' | 'duplicate' | 'parent' | 'depth' | 'limit' | 'unknown' | 'too_many';

/** Demande refusée pour une raison que la personne peut corriger. */
export class FolderRefused extends Error {
	constructor(readonly reason: FolderRefusalReason) {
		super(`media folder refused: ${reason}`);
	}
}

interface FolderRow {
	id: string;
	parent_id: string | null;
	name: string;
}

/** Lignes touchées par une écriture : `meta.changes` sur D1, `changes` sur le SQLite des tests. */
function changedRows(result: unknown): number {
	const value = result as { meta?: { changes?: number }; changes?: number | bigint } | null;
	return Number(value?.meta?.changes ?? value?.changes ?? 0);
}

const sameName = (a: string, b: string) => a.localeCompare(b, undefined, { sensitivity: 'accent' }) === 0;

function cleanName(raw: string): string {
	const name = raw.replace(/\s+/g, ' ').trim();
	if (!name || name.length > MAX_FOLDER_NAME) throw new FolderRefused('name');
	return name;
}

export async function listFolders(db: D1Like, siteId: string): Promise<MediaFolder[]> {
	const { results } = await db
		.prepare('SELECT id, parent_id, name FROM media_folders WHERE site_id = ? ORDER BY name COLLATE NOCASE, created_at')
		.bind(siteId)
		.all<FolderRow>();
	return (results ?? []).map((row) => ({ id: row.id, parentId: row.parent_id, name: row.name }));
}

/** Niveau d'un dossier : 1 à la racine. Un parent introuvable arrête le calcul là où il est. */
function depthOf(folders: MediaFolder[], id: string | null): number {
	let depth = 0;
	let current = id;
	const seen = new Set<string>();
	while (current && !seen.has(current)) {
		seen.add(current);
		depth += 1;
		current = folders.find((folder) => folder.id === current)?.parentId ?? null;
	}
	return depth;
}

/** Chemin lisible d'un dossier (« Artistes / Expositions »), ou '' pour la racine. */
export function folderPath(folders: MediaFolder[], id: string | null): string {
	const names: string[] = [];
	let current = id;
	const seen = new Set<string>();
	while (current && !seen.has(current)) {
		seen.add(current);
		const folder = folders.find((candidate) => candidate.id === current);
		if (!folder) break;
		names.unshift(folder.name);
		current = folder.parentId;
	}
	return names.join(' / ');
}

export async function createFolder(db: D1Like, siteId: string, rawName: string, parentId: string | null): Promise<MediaFolder> {
	const name = cleanName(rawName);
	const folders = await listFolders(db, siteId);
	if (folders.length >= MAX_FOLDERS_PER_SITE) throw new FolderRefused('limit');
	if (parentId !== null && !folders.some((folder) => folder.id === parentId)) throw new FolderRefused('parent');
	if (depthOf(folders, parentId) + 1 > MAX_FOLDER_DEPTH) throw new FolderRefused('depth');
	if (folders.some((folder) => folder.parentId === parentId && sameName(folder.name, name))) throw new FolderRefused('duplicate');

	const folder: MediaFolder = { id: crypto.randomUUID(), parentId, name };
	await db
		.prepare('INSERT INTO media_folders (id, site_id, parent_id, name, created_at) VALUES (?, ?, ?, ?, ?)')
		.bind(folder.id, siteId, parentId, name, new Date().toISOString())
		.run();
	return folder;
}

export async function renameFolder(db: D1Like, siteId: string, folderId: string, rawName: string): Promise<MediaFolder> {
	const name = cleanName(rawName);
	const folders = await listFolders(db, siteId);
	const folder = folders.find((candidate) => candidate.id === folderId);
	if (!folder) throw new FolderRefused('unknown');
	if (folders.some((other) => other.id !== folderId && other.parentId === folder.parentId && sameName(other.name, name))) {
		throw new FolderRefused('duplicate');
	}
	await db.prepare('UPDATE media_folders SET name = ? WHERE id = ? AND site_id = ?').bind(name, folderId, siteId).run();
	return { ...folder, name };
}

/** Supprime le dossier seul : ses fichiers et ses sous-dossiers passent dans le dossier parent. */
export async function deleteFolder(db: D1Like, siteId: string, folderId: string): Promise<{ parentId: string | null }> {
	const folder = (await listFolders(db, siteId)).find((candidate) => candidate.id === folderId);
	if (!folder) throw new FolderRefused('unknown');
	await db.prepare('UPDATE media SET folder_id = ? WHERE site_id = ? AND folder_id = ?').bind(folder.parentId, siteId, folderId).run();
	await db
		.prepare('UPDATE media_folders SET parent_id = ? WHERE site_id = ? AND parent_id = ?')
		.bind(folder.parentId, siteId, folderId)
		.run();
	await db.prepare('DELETE FROM media_folders WHERE id = ? AND site_id = ?').bind(folderId, siteId).run();
	return { parentId: folder.parentId };
}

/** Range des fichiers du site dans un dossier, ou à la racine (`null`). Rend le nombre de fichiers rangés. */
export async function moveMedia(db: D1Like, siteId: string, mediaIds: string[], folderId: string | null): Promise<number> {
	const ids = [...new Set(mediaIds)];
	if (ids.length === 0) return 0;
	if (ids.length > MAX_MOVED_AT_ONCE) throw new FolderRefused('too_many');
	if (folderId !== null) {
		const found = await db.prepare('SELECT id FROM media_folders WHERE id = ? AND site_id = ?').bind(folderId, siteId).first<{ id: string }>();
		if (!found) throw new FolderRefused('unknown');
	}
	let moved = 0;
	// D1 limite le nombre de paramètres d'une requête : par paquets.
	for (let start = 0; start < ids.length; start += 50) {
		const batch = ids.slice(start, start + 50);
		moved += changedRows(
			await db
				.prepare(`UPDATE media SET folder_id = ? WHERE site_id = ? AND id IN (${batch.map(() => '?').join(', ')})`)
				.bind(folderId, siteId, ...batch)
				.run()
		);
	}
	return moved;
}
