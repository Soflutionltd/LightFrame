/**
 * LIGHTFRAME — Réglage de la sauvegarde dans un dossier, gardé par ce navigateur (IndexedDB).
 *
 * Le dossier choisi ne peut pas quitter le navigateur : ni le serveur ni un autre ordinateur ne le
 * connaissent. Un réglage par site.
 */

export type FolderFrequency = 'off' | 'open' | 'daily' | 'weekly';
export const FOLDER_FREQUENCIES: readonly FolderFrequency[] = ['open', 'daily', 'weekly', 'off'];

export interface FolderSettings {
	folder: FileSystemDirectoryHandle;
	frequency: FolderFrequency;
	/** Fin de la dernière copie réussie, ISO. */
	lastRunAt: string | null;
}

const DB_NAME = 'lightframe-backup-folder';
const STORE = 'sites';

function open(): Promise<IDBDatabase> {
	return new Promise((resolve, reject) => {
		const request = indexedDB.open(DB_NAME, 1);
		request.onupgradeneeded = () => request.result.createObjectStore(STORE);
		request.onsuccess = () => resolve(request.result);
		request.onerror = () => reject(request.error);
	});
}

async function transact<T>(mode: IDBTransactionMode, work: (store: IDBObjectStore) => IDBRequest): Promise<T> {
	const db = await open();
	try {
		return await new Promise<T>((resolve, reject) => {
			const request = work(db.transaction(STORE, mode).objectStore(STORE));
			request.onsuccess = () => resolve(request.result as T);
			request.onerror = () => reject(request.error);
		});
	} finally {
		db.close();
	}
}

export async function readFolderSettings(siteId: string): Promise<FolderSettings | null> {
	if (typeof indexedDB === 'undefined') return null;
	return (await transact<FolderSettings | undefined>('readonly', (store) => store.get(siteId))) ?? null;
}

export async function writeFolderSettings(siteId: string, settings: FolderSettings): Promise<void> {
	await transact('readwrite', (store) => store.put(settings, siteId));
}

export async function forgetFolderSettings(siteId: string): Promise<void> {
	await transact('readwrite', (store) => store.delete(siteId));
}

const DAY = 24 * 60 * 60 * 1000;
/** À chaque ouverture de l'admin, une copie au plus par heure : naviguer entre les pages n'en relance pas. */
const OPEN_GAP = 60 * 60 * 1000;

/** Une copie est due : au plus une par heure à l'ouverture, une par jour ou une par semaine. */
export function folderBackupDue(settings: Pick<FolderSettings, 'frequency' | 'lastRunAt'>, now: Date): boolean {
	if (settings.frequency === 'off') return false;
	if (!settings.lastRunAt) return true;
	const gap = settings.frequency === 'open' ? OPEN_GAP : settings.frequency === 'daily' ? DAY : 7 * DAY;
	// Une marge d'une heure : une copie faite à 9 h 05 ne bloque pas celle de 9 h le lendemain.
	return now.getTime() - Date.parse(settings.lastRunAt) >= gap - (settings.frequency === 'open' ? 0 : OPEN_GAP);
}
