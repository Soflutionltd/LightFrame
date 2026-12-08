/**
 * LIGHTFRAME — Sauvegarde dans un dossier de l'ordinateur, côté navigateur.
 *
 * La personne choisit un dossier une fois ; le navigateur y range le site sous `lightframe-<adresse>/` :
 *   files/<empreinte>/<nom>               les fichiers, partagés entre toutes les copies
 *   snapshots/<copie>/manifest.json       écrit en dernier : sa présence dit que la copie est entière
 *   snapshots/<copie>/files.json          liste des fichiers de cette copie
 *   snapshots/<copie>/data/<table>.json   pages, articles, réglages, membres
 *
 * Seuls les fichiers absents du dossier sont téléchargés : après la première copie, chaque passage ne
 * prend que ce qui a changé. Les données, petites, sont copiées en entier à chaque passage, ce qui
 * permet de revenir au site d'un jour précis. Même plan qu'une archive : une copie se restaure par
 * le même chemin.
 *
 * L'accès à un dossier choisi n'existe que dans les navigateurs Chromium (Chrome, Edge) : ailleurs,
 * `folderBackupSupported()` est faux et l'archive téléchargée reste le moyen de garder une copie.
 */
import { LEGACY_POOL, newSnapshotId, poolKey, type BackupFile, type BackupManifest } from './backup-format.js';
import { ArchiveError, type ArchiveProgress } from './backup-archive.js';

type Permission = 'granted' | 'denied' | 'prompt';
type PermissionHandle = FileSystemDirectoryHandle & {
	queryPermission(options: { mode: 'readwrite' }): Promise<Permission>;
	requestPermission(options: { mode: 'readwrite' }): Promise<Permission>;
	entries(): AsyncIterableIterator<[string, FileSystemHandle]>;
};
type PickerWindow = Window & { showDirectoryPicker?: (options: { id: string; mode: 'readwrite' }) => Promise<FileSystemDirectoryHandle> };

export function folderBackupSupported(): boolean {
	return typeof window !== 'undefined' && typeof (window as PickerWindow).showDirectoryPicker === 'function';
}

/** Ouvre le sélecteur de dossier ; rend null si la personne l'a fermé sans choisir. */
export async function pickBackupFolder(): Promise<FileSystemDirectoryHandle | null> {
	const picker = (window as PickerWindow).showDirectoryPicker;
	if (!picker) return null;
	try {
		return await picker.call(window, { id: 'lightframe-backups', mode: 'readwrite' });
	} catch (cause) {
		if (cause instanceof DOMException && cause.name === 'AbortError') return null;
		throw cause;
	}
}

/** Droit d'écrire dans le dossier : `prompt` après un redémarrage du navigateur, tant que la personne n'a pas cliqué. */
export async function folderPermission(folder: FileSystemDirectoryHandle, ask: boolean): Promise<Permission> {
	const handle = folder as PermissionHandle;
	const current = await handle.queryPermission({ mode: 'readwrite' });
	// Demander exige un clic de la personne : seul un bouton passe `ask`.
	return current === 'prompt' && ask ? handle.requestPermission({ mode: 'readwrite' }) : current;
}

export const siteFolderName = (slug: string) => `lightframe-${slug.replace(/[^a-z0-9-]+/gi, '-').replace(/^-+|-+$/g, '') || 'site'}`;

async function directory(root: FileSystemDirectoryHandle, path: string, create: boolean): Promise<FileSystemDirectoryHandle | null> {
	let current = root;
	for (const part of path.split('/').filter(Boolean)) {
		try {
			current = await current.getDirectoryHandle(part, { create });
		} catch (cause) {
			if (!create && cause instanceof DOMException && cause.name === 'NotFoundError') return null;
			throw cause;
		}
	}
	return current;
}

function split(path: string): { dir: string; name: string } {
	const index = path.lastIndexOf('/');
	return { dir: path.slice(0, index + 1), name: path.slice(index + 1) };
}

async function fileAt(root: FileSystemDirectoryHandle, path: string): Promise<File | null> {
	const { dir, name } = split(path);
	const parent = await directory(root, dir, false);
	if (!parent) return null;
	try {
		return await (await parent.getFileHandle(name)).getFile();
	} catch (cause) {
		if (cause instanceof DOMException && (cause.name === 'NotFoundError' || cause.name === 'TypeMismatchError')) return null;
		throw cause;
	}
}

/** Écrit un fichier ; le navigateur ne le remplace qu'une fois l'écriture finie, jamais à moitié. */
async function writeAt(root: FileSystemDirectoryHandle, path: string, body: string | ReadableStream<Uint8Array>): Promise<void> {
	const { dir, name } = split(path);
	const parent = await directory(root, dir, true);
	if (!parent) throw new ArchiveError('server', path);
	const writable = await (await parent.getFileHandle(name, { create: true })).createWritable();
	if (typeof body === 'string') {
		await writable.write(body);
		await writable.close();
	} else {
		await body.pipeTo(writable);
	}
}

async function failure(response: Response): Promise<ArchiveError> {
	const body = (await response.json().catch(() => null)) as { message?: string } | null;
	return new ArchiveError('server', body?.message ?? `${response.status}`);
}

const encodePath = (path: string) => path.split('/').map(encodeURIComponent).join('/');

export interface FolderBackupResult {
	snapshotId: string;
	/** Fichiers téléchargés à ce passage ; les autres étaient déjà dans le dossier. */
	downloaded: number;
	skipped: number;
	missing: number;
}

/** Copie le site dans le dossier : les données en entier, les fichiers seulement s'ils manquent. */
export async function backupToFolder(
	base: string,
	root: FileSystemDirectoryHandle,
	slug: string,
	onProgress: (progress: ArchiveProgress) => void
): Promise<FolderBackupResult> {
	const start = await fetch(`${base}/download/manifest`);
	if (!start.ok) throw await failure(start);
	const { manifest, files } = (await start.json()) as { manifest: BackupManifest; files: BackupFile[] };
	const site = await directory(root, siteFolderName(slug), true);
	if (!site) throw new ArchiveError('server', slug);
	const snapshot = `snapshots/${manifest.snapshotId}/`;
	const tables = Object.keys(manifest.tables);
	const total = tables.length + files.length;
	const result: FolderBackupResult = { snapshotId: manifest.snapshotId, downloaded: 0, skipped: 0, missing: 0 };
	const missing: string[] = [];
	let done = 0;
	onProgress({ done, total });

	await writeAt(site, `${snapshot}files.json`, JSON.stringify(files));
	for (const table of tables) {
		const response = await fetch(`${base}/download/data/${encodeURIComponent(table)}`);
		if (!response.ok || !response.body) throw await failure(response);
		await writeAt(site, `${snapshot}data/${table}.json`, response.body);
		onProgress({ done: (done += 1), total });
	}
	for (const file of files) {
		const path = poolKey(file, LEGACY_POOL);
		const present = await fileAt(site, path);
		// Même empreinte et même taille : c'est déjà ce fichier-là, inutile de le retélécharger.
		if (present && present.size === file.size) {
			result.skipped += 1;
		} else {
			const response = await fetch(`${base}/download/file/${encodePath(file.key)}`);
			if (response.status === 404) {
				missing.push(file.key);
			} else if (!response.ok || !response.body) {
				throw await failure(response);
			} else {
				await writeAt(site, path, response.body);
				result.downloaded += 1;
			}
		}
		onProgress({ done: (done += 1), total });
	}
	result.missing = missing.length;
	// Écrit en dernier : sans lui, une copie interrompue ne se propose pas à la restauration.
	await writeAt(site, `${snapshot}manifest.json`, JSON.stringify({ ...manifest, missing }));
	return result;
}

export interface FolderSnapshot {
	snapshotId: string;
	createdAt: string;
	siteName: string;
	files: number;
	bytes: number;
}

async function readJson<T>(root: FileSystemDirectoryHandle, path: string): Promise<T | null> {
	const file = await fileAt(root, path);
	if (!file) return null;
	try {
		return JSON.parse(await file.text()) as T;
	} catch (cause) {
		if (cause instanceof SyntaxError) return null;
		throw cause;
	}
}

async function snapshotIds(site: FileSystemDirectoryHandle): Promise<string[]> {
	const snapshots = await directory(site, 'snapshots', false);
	if (!snapshots) return [];
	const ids: string[] = [];
	for await (const [name, handle] of (snapshots as PermissionHandle).entries()) {
		if (handle.kind === 'directory') ids.push(name);
	}
	return ids.sort().reverse();
}

/** Copies entières du site dans le dossier, de la plus récente à la plus ancienne. */
export async function listFolderSnapshots(root: FileSystemDirectoryHandle, slug: string): Promise<FolderSnapshot[]> {
	const site = await directory(root, siteFolderName(slug), false);
	if (!site) return [];
	const found: FolderSnapshot[] = [];
	for (const id of await snapshotIds(site)) {
		const manifest = await readJson<BackupManifest>(site, `snapshots/${id}/manifest.json`);
		if (manifest?.format !== 'lightframe-backup') continue;
		found.push({ snapshotId: id, createdAt: manifest.createdAt, siteName: manifest.site.name, files: manifest.files, bytes: manifest.bytes });
	}
	return found;
}

/** Envoie une copie du dossier au site ; rend l'identifiant de la sauvegarde, prête à être restaurée. */
export async function uploadFromFolder(
	base: string,
	root: FileSystemDirectoryHandle,
	slug: string,
	snapshotId: string,
	onProgress: (progress: ArchiveProgress) => void
): Promise<{ snapshotId: string; siteName: string; createdAt: string }> {
	const site = await directory(root, siteFolderName(slug), false);
	const snapshot = `snapshots/${snapshotId}/`;
	const manifest = site ? await readJson<BackupManifest>(site, `${snapshot}manifest.json`) : null;
	const files = site ? await readJson<BackupFile[]>(site, `${snapshot}files.json`) : null;
	if (!site || !manifest || !files) throw new ArchiveError('no_manifest');
	const missing = new Set(manifest.missing ?? []);
	const parts = [
		`files.json`,
		...Object.keys(manifest.tables).map((table) => `data/${table}.json`),
		...files.filter((file) => !missing.has(file.key)).map((file) => poolKey(file, LEGACY_POOL))
	];
	// Identifiant neuf sur le site : la copie y devient une archive envoyée, comme un ZIP.
	const target = newSnapshotId(new Date());
	let done = 0;
	onProgress({ done, total: parts.length });
	for (const part of parts) {
		const local = await fileAt(site, part.startsWith('files/') ? part : `${snapshot}${part}`);
		if (!local) throw new ArchiveError('server', part);
		const response = await fetch(`${base}/upload/${target}/${encodePath(part)}`, { method: 'PUT', body: local });
		if (!response.ok) throw await failure(response);
		onProgress({ done: (done += 1), total: parts.length });
	}
	const finish = await fetch(`${base}/upload/${target}/finish`, { method: 'POST', body: JSON.stringify(manifest) });
	if (!finish.ok) throw await failure(finish);
	return (await finish.json()) as { snapshotId: string; siteName: string; createdAt: string };
}

/**
 * Ménage : garde les `keep` copies les plus récentes et retire les fichiers que plus aucune ne cite.
 * Rend le nombre de copies et de fichiers retirés.
 */
export async function cleanFolder(root: FileSystemDirectoryHandle, slug: string, keep: number): Promise<{ snapshots: number; files: number }> {
	const site = await directory(root, siteFolderName(slug), false);
	if (!site) return { snapshots: 0, files: 0 };
	const ids = await snapshotIds(site);
	const snapshots = await directory(site, 'snapshots', false);
	const removed = { snapshots: 0, files: 0 };
	const kept: string[] = [];
	for (const id of ids) {
		const whole = (await fileAt(site, `snapshots/${id}/manifest.json`)) !== null;
		if (whole && kept.length < keep) {
			kept.push(id);
		} else if ((whole || kept.length > 0) && snapshots) {
			// Une copie interrompue plus ancienne qu'une copie entière ne sera jamais finie.
			await snapshots.removeEntry(id, { recursive: true });
			removed.snapshots += 1;
		}
	}
	const cited = new Set<string>();
	// La copie interrompue la plus récente garde ses fichiers : elle est peut-être en cours.
	for (const id of await snapshotIds(site)) {
		for (const file of (await readJson<BackupFile[]>(site, `snapshots/${id}/files.json`)) ?? []) cited.add(poolKey(file, LEGACY_POOL));
	}
	const pool = await directory(site, LEGACY_POOL, false);
	if (!pool) return removed;
	const emptied: string[] = [];
	for await (const [etag, folder] of (pool as PermissionHandle).entries()) {
		if (folder.kind !== 'directory') continue;
		let left = 0;
		for await (const [name] of (folder as PermissionHandle).entries()) {
			if (cited.has(`${LEGACY_POOL}${etag}/${name}`)) {
				left += 1;
				continue;
			}
			await (folder as FileSystemDirectoryHandle).removeEntry(name);
			removed.files += 1;
		}
		if (left === 0) emptied.push(etag);
	}
	// Retirés après le parcours : on ne change pas un dossier pendant qu'on le lit.
	for (const etag of emptied) await pool.removeEntry(etag, { recursive: true });
	return removed;
}
