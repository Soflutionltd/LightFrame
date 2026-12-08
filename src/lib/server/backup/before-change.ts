/**
 * LIGHTFRAME — Point de restauration pris par une route avant un gros changement.
 *
 * Ne bloque jamais l'action : une instance sans base D1 ou sans bucket n'en prend pas, un point
 * qui échoue est noté dans l'historique des sauvegardes du site, où son erreur se lit, et si même
 * cette note échoue (base indisponible, migration pas encore passée), l'erreur part dans les journaux.
 */
import type { MediaItemRecord } from '#lib/db/types.js';
import { encodeBackupError } from './errors.js';
import type { CheckpointReason } from './format.js';
import { backupContext, BackupUnavailableError } from './context.js';
import { protectFiles, takeCheckpoint } from './checkpoint.js';
import { recordFailedStart, type BackupContext, type BackupRun } from './runs.js';

function logFailure(what: string, cause: unknown): null {
	console.error(`[backup] ${what}`, cause);
	return null;
}

function contextOrNull(): BackupContext | null {
	try {
		return backupContext();
	} catch (cause) {
		return cause instanceof BackupUnavailableError ? null : logFailure('contexte indisponible', cause);
	}
}

async function noteFailure(ctx: BackupContext, siteId: string, reason: CheckpointReason, userId: string | null, cause: unknown): Promise<null> {
	const failure = cause instanceof Error ? cause : new Error(String(cause));
	try {
		await recordFailedStart(ctx, { siteId, target: 'r2', source: 'pre-restore', reason, userId }, encodeBackupError(failure));
	} catch (noteCause) {
		logFailure(`point « ${reason} » du site ${siteId} échoué, et sa note aussi`, noteCause);
	}
	return null;
}

/** Point de restauration avant un changement ; null s'il n'a pas pu être pris (raison notée dans l'historique). */
export async function checkpointBefore(siteId: string, reason: CheckpointReason, userId: string | null): Promise<BackupRun | null> {
	const ctx = contextOrNull();
	if (!ctx) return null;
	try {
		return await takeCheckpoint(ctx, siteId, reason, userId);
	} catch (cause) {
		return noteFailure(ctx, siteId, reason, userId, cause);
	}
}

/**
 * Clés de stockage d'un média : l'original et ses tailles réduites, qui disparaissent avec lui.
 * Une clé hors du dossier du site est ignorée ; une clé inconnue du point n'y est pas copiée.
 */
export function mediaFileKeys(siteId: string, media: Pick<MediaItemRecord, 'filename' | 'variants'>): string[] {
	const folder = `/${siteId}/`;
	const variants = (media.variants ?? []).flatMap(({ url }) => {
		const at = url.indexOf(folder);
		return at < 0 ? [] : [url.slice(at + 1)];
	});
	return [media.filename, ...variants];
}

/** Point de restauration avant de supprimer ou de remplacer des fichiers de la médiathèque. */
export async function protectFilesBefore(siteId: string, keys: readonly string[], userId: string | null): Promise<BackupRun | null> {
	const ctx = contextOrNull();
	if (!ctx) return null;
	try {
		return await protectFiles(ctx, siteId, keys, userId);
	} catch (cause) {
		return noteFailure(ctx, siteId, 'delete', userId, cause);
	}
}

/**
 * Point de restauration de chaque site de l'instance avant une mise à jour de LightFrame, qui les
 * touche tous. Un site dont le point échoue n'empêche pas les autres ; l'échec se lit dans son historique.
 */
export async function checkpointAllSites(reason: CheckpointReason, userId: string | null): Promise<void> {
	const ctx = contextOrNull();
	if (!ctx) return;
	let siteIds: string[];
	try {
		const { results } = await ctx.dbs.content.prepare('SELECT id FROM sites ORDER BY created_at').all<{ id: string }>();
		siteIds = (results ?? []).map(({ id }) => id);
	} catch (cause) {
		logFailure(`liste des sites illisible avant « ${reason} »`, cause);
		return;
	}
	for (const id of siteIds) {
		try {
			await takeCheckpoint(ctx, id, reason, userId);
		} catch (cause) {
			await noteFailure(ctx, id, reason, userId, cause);
		}
	}
}
