/**
 * LIGHTFRAME — Archive complète du site, côté navigateur.
 *
 * Téléchargement : le navigateur demande les tables et les fichiers un par un et les range dans
 * un ZIP, sans que le serveur porte jamais l'archive entière. Envoi : l'archive est relue entrée
 * par entrée et déposée sur le site, pour être restaurée comme une sauvegarde locale.
 */
import { downloadZip } from 'client-zip';
import { newSnapshotId, poolKey, type BackupFile, type BackupManifest } from './backup-format.js';
import { readZipEntries } from './zip-reader.js';

export interface ArchiveProgress {
	done: number;
	total: number;
}

export class ArchiveError extends Error {
	constructor(
		readonly code: 'server' | 'no_manifest',
		message = ''
	) {
		super(message || code);
	}
}

async function failure(response: Response): Promise<ArchiveError> {
	const body = (await response.json().catch(() => null)) as { message?: string } | null;
	return new ArchiveError('server', body?.message ?? `${response.status}`);
}

const encodePath = (path: string) => path.split('/').map(encodeURIComponent).join('/');

/** Assemble l'archive du site et la propose au téléchargement. */
export async function downloadArchive(base: string, onProgress: (progress: ArchiveProgress) => void): Promise<{ missing: number }> {
	const start = await fetch(`${base}/download/manifest`);
	if (!start.ok) throw await failure(start);
	const { manifest, files, filename } = (await start.json()) as { manifest: BackupManifest; files: BackupFile[]; filename: string };
	const tables = Object.keys(manifest.tables);
	const total = tables.length + files.length;
	const missing: string[] = [];
	let done = 0;
	onProgress({ done, total });

	async function* entries() {
		yield { name: 'files.json', input: JSON.stringify(files) };
		for (const table of tables) {
			const response = await fetch(`${base}/download/data/${encodeURIComponent(table)}`);
			if (!response.ok) throw await failure(response);
			yield { name: `data/${table}.json`, input: response };
			onProgress({ done: (done += 1), total });
		}
		for (const file of files) {
			const response = await fetch(`${base}/download/file/${encodePath(file.key)}`);
			if (response.status === 404) {
				// Supprimé depuis la liste : noté dans le manifeste, comme pour une sauvegarde programmée.
				missing.push(file.key);
			} else if (!response.ok) {
				throw await failure(response);
			} else {
				yield { name: poolKey(file), input: response, size: file.size };
			}
			onProgress({ done: (done += 1), total });
		}
		// Écrit en dernier : il sait quels fichiers ont manqué.
		yield { name: 'manifest.json', input: JSON.stringify({ ...manifest, missing }) };
	}

	const blob = await downloadZip(entries()).blob();
	const url = URL.createObjectURL(blob);
	const link = document.createElement('a');
	link.href = url;
	link.download = filename;
	link.click();
	URL.revokeObjectURL(url);
	return { missing: missing.length };
}

/** Dépose une archive sur le site ; rend l'identifiant de la sauvegarde, prête à être restaurée. */
export async function uploadArchive(
	file: File,
	base: string,
	onProgress: (progress: ArchiveProgress) => void
): Promise<{ snapshotId: string; siteName: string; createdAt: string }> {
	const entries = await readZipEntries(file);
	const manifest = entries.find((entry) => entry.name === 'manifest.json');
	if (!manifest) throw new ArchiveError('no_manifest');
	const parts = entries.filter((entry) => entry.name === 'files.json' || entry.name.startsWith('data/') || entry.name.startsWith('files/'));
	const snapshotId = newSnapshotId(new Date());
	let done = 0;
	onProgress({ done, total: parts.length });
	for (const entry of parts) {
		const response = await fetch(`${base}/upload/${snapshotId}/${encodePath(entry.name)}`, { method: 'PUT', body: await entry.blob() });
		if (!response.ok) throw await failure(response);
		onProgress({ done: (done += 1), total: parts.length });
	}
	const finish = await fetch(`${base}/upload/${snapshotId}/finish`, { method: 'POST', body: await (await manifest.blob()).text() });
	if (!finish.ok) throw await failure(finish);
	return (await finish.json()) as { snapshotId: string; siteName: string; createdAt: string };
}
