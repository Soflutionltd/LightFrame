/**
 * LIGHTFRAME — Copie du site dans un dossier de l'ordinateur : une seule à la fois dans l'onglet,
 * qu'elle parte de la page Sauvegardes ou toute seule à l'ouverture de l'admin.
 */
import type { ArchiveProgress } from '#lib/utils/backup-archive.js';
import { backupToFolder, folderPermission, type FolderBackupResult } from '#lib/utils/backup-folder.js';
import { readFolderSettings, writeFolderSettings } from '#lib/utils/backup-folder-settings.js';

export const folderBackup = $state<{ running: boolean; progress: ArchiveProgress | null }>({ running: false, progress: null });

export class FolderAccessError extends Error {
	constructor() {
		super('folder_access');
	}
}

/**
 * Copie le site dans son dossier et note l'heure de la copie. `ask` : la copie part d'un clic,
 * le navigateur peut redemander l'accès au dossier. Rend null si une copie tourne déjà ou
 * qu'aucun dossier n'est choisi.
 */
export async function runFolderBackup(base: string, siteId: string, slug: string, ask: boolean): Promise<FolderBackupResult | null> {
	if (folderBackup.running) return null;
	const settings = await readFolderSettings(siteId);
	if (!settings) return null;
	if ((await folderPermission(settings.folder, ask)) !== 'granted') throw new FolderAccessError();
	folderBackup.running = true;
	folderBackup.progress = { done: 0, total: 0 };
	try {
		const result = await backupToFolder(base, settings.folder, slug, (progress) => (folderBackup.progress = progress));
		// Relu : le réglage a pu changer pendant la copie.
		const latest = await readFolderSettings(siteId);
		if (latest) await writeFolderSettings(siteId, { ...latest, lastRunAt: new Date().toISOString() });
		return result;
	} finally {
		folderBackup.running = false;
		folderBackup.progress = null;
	}
}
