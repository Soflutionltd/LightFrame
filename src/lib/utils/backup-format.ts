/**
 * LIGHTFRAME — Format d'une sauvegarde, partagé entre le serveur et le navigateur
 * (qui assemble l'archive téléchargée et envoie celle à restaurer).
 */

export const BACKUP_FORMAT = 'lightframe-backup';
/** 2 : sauvegardes complètes et incrémentales, fichiers rangés par complète (`pool`). */
export const BACKUP_VERSION = 2;

/** Préfixe des sauvegardes dans le bucket du site ; la route publique des médias le refuse. */
export const BACKUP_PREFIX = '_backups/';

export type BackupTarget = 'r2' | 's3';
export type BackupSource = 'manual' | 'schedule' | 'pre-restore' | 'upload';
/**
 * Motif d'un point de restauration (source `pre-restore`) : la copie prise juste avant un gros changement.
 * restore : avant une restauration ; update : avant une mise à jour de LightFrame ; import : avant un import ;
 * delete : avant une suppression ; ai : avant les changements d'un assistant IA ; styles : avant la publication
 * des styles ou des menus du site.
 */
export type CheckpointReason = 'restore' | 'update' | 'import' | 'delete' | 'ai' | 'styles';
export const CHECKPOINT_REASONS: readonly CheckpointReason[] = ['restore', 'update', 'import', 'delete', 'ai', 'styles'];

export function isCheckpointReason(value: unknown): value is CheckpointReason {
	return CHECKPOINT_REASONS.some((reason) => reason === value);
}
export type Row = Record<string, unknown>;
/** full : tous les fichiers sont recopiés ; incremental : seuls ceux qui manquent à la complète de référence. */
export type BackupMode = 'full' | 'incremental';

export interface BackupFile {
	/** Clé du fichier dans le bucket du site, préfixe du site compris. */
	key: string;
	size: number;
	etag: string;
	contentType: string;
	originalName: string;
}

export interface BackupManifest {
	format: typeof BACKUP_FORMAT;
	version: number;
	snapshotId: string;
	createdAt: string;
	source: BackupSource;
	site: { id: string; slug: string; name: string };
	tables: Record<string, number>;
	files: number;
	bytes: number;
	/** Fichiers listés mais disparus avant d'être copiés. */
	missing: string[];
	/** Absents d'une sauvegarde de version 1 : complète, fichiers dans le stock commun `files/`. */
	mode?: BackupMode;
	/** Dossier des fichiers à la destination : `pools/<complète>/`, ou `files/` (version 1, archive envoyée). */
	pool?: string;
	/** Complète de référence d'une incrémentale. */
	base?: string;
	/** Motif d'un point de restauration. */
	reason?: CheckpointReason;
}

/** Identifiant d'une sauvegarde : horodatage lisible et triable, plus un suffixe unique. */
export function newSnapshotId(now: Date): string {
	const stamp = now.toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');
	return `${stamp}-${crypto.randomUUID().slice(0, 8)}`;
}

const SNAPSHOT_ID = /^\d{8}T\d{6}Z-[0-9a-f]{8}$/;

export function isSnapshotId(value: string): boolean {
	return SNAPSHOT_ID.test(value);
}

/** Stock commun des sauvegardes de version 1 et des archives envoyées. */
export const LEGACY_POOL = 'files/';

/** Dossier des fichiers d'une complète, que ses incrémentales complètent. */
export const fullPool = (snapshotId: string) => `pools/${snapshotId}/`;

const POOL = /^pools\/\d{8}T\d{6}Z-[0-9a-f]{8}\/$/;

export function isPool(value: unknown): value is string {
	return value === LEGACY_POOL || (typeof value === 'string' && POOL.test(value));
}

export const snapshotKey = (snapshotId: string, path: string) => `snapshots/${snapshotId}/${path}`;

/** Emplacement d'un fichier dans une sauvegarde : son empreinte le distingue d'une version remplacée. */
export function poolKey(file: Pick<BackupFile, 'key' | 'etag'>, pool: string = LEGACY_POOL): string {
	const name = file.key.slice(file.key.lastIndexOf('/') + 1);
	return `${pool}${file.etag}/${name}`;
}

/** Nom de l'archive téléchargée. */
export function archiveFilename(slug: string, now: Date): string {
	const safeSlug = slug.replace(/[^a-z0-9-]+/gi, '-').replace(/^-+|-+$/g, '') || 'site';
	return `lightframe-${safeSlug}-${now.toISOString().slice(0, 10)}.zip`;
}
