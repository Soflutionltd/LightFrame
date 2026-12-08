/**
 * LIGHTFRAME — Points de restauration automatiques.
 *
 * Avant un gros changement (mise à jour, import, suppression, styles publiés, assistant IA), une copie
 * du site est prise dans le stockage de l'hébergeur, comme les points de restauration de Windows.
 * Un point ne copie que les fichiers nouveaux depuis la dernière complète : il coûte peu. Ses données
 * (pages, réglages, comptes) sont copiées tout de suite, avant le changement ; ses fichiers suivent,
 * par étapes, et un fichier sur le point d'être supprimé est copié en premier (`preserveFile`).
 *
 * Un même motif réutilise le point pris dans les minutes qui précèdent, tant que rien n'a été créé
 * ni modifié depuis : supprimer vingt pages d'affilée ne prend qu'un point, mais une page retouchée
 * entre deux suppressions en fait prendre un nouveau, pour que chaque suppression reste annulable.
 */
import type { D1Like } from '#lib/db/d1-adapter.js';
import type { CheckpointReason } from './format.js';
import { newSnapshotId } from './format.js';
import { advanceRun, getRun, insertRun, preserveFile, type BackupContext, type BackupRun, type Budget } from './runs.js';
import { checkpointsEnabled } from './settings.js';

const MINUTE = 60_000;

/** Tables du site qui datent leurs créations ou leurs modifications. */
const DATED_TABLES: readonly { table: string; column: string; site: string }[] = [
	{ table: 'sites', column: 'updated_at', site: 'id = ?1' },
	...['pages', 'posts', 'artworks', 'collections', 'menus', 'products'].map((table) => ({ table, column: 'updated_at', site: 'site_id = ?1' })),
	...['shop_settings', 'content_translations'].map((table) => ({ table, column: 'updated_at', site: 'site_id = ?1' })),
	...['media', 'media_folders', 'redirects'].map((table) => ({ table, column: 'created_at', site: 'site_id = ?1' })),
	{ table: 'collection_items', column: 'updated_at', site: 'collection_id IN (SELECT id FROM collections WHERE site_id = ?1)' }
];

// julianday : les dates sont écrites en ISO (`…T…Z`) ou par SQLite (`… …`), il compare les deux.
const CHANGED_SINCE = `SELECT ${DATED_TABLES.map(
	({ table, column, site }) => `EXISTS (SELECT 1 FROM ${table} WHERE ${site} AND julianday(${column}) > julianday(?2))`
).join(' OR ')} AS changed`;

/** Vrai si une ligne du site a été créée ou modifiée après `since`. Une suppression ne date rien. */
async function siteChangedSince(db: D1Like, siteId: string, since: string): Promise<boolean> {
	const row = await db.prepare(CHANGED_SINCE).bind(siteId, since).first<{ changed: number }>();
	return Boolean(row?.changed);
}

/** Combien de temps un point sert pour le même motif. Une restauration prend toujours le sien. */
export const CHECKPOINT_REUSE_MS: Record<CheckpointReason, number> = {
	restore: 0,
	update: 10 * MINUTE,
	import: 10 * MINUTE,
	delete: 10 * MINUTE,
	styles: 10 * MINUTE,
	ai: 30 * MINUTE
};

/** Budget d'un point pris pendant une action : les données, puis au plus deux secondes de fichiers. */
export const checkpointBudget = (): Budget => ({ deadline: Date.now() + 2_000, files: 25 });

/**
 * Prend un point de restauration, ou réutilise le point récent du même motif, et copie ses données.
 * Rend null quand le site a coupé les points de restauration.
 */
export async function takeCheckpoint(
	ctx: BackupContext,
	siteId: string,
	reason: CheckpointReason,
	userId: string | null,
	budget: Budget = checkpointBudget()
): Promise<BackupRun | null> {
	if (!(await checkpointsEnabled(ctx.dbs.content, siteId))) return null;
	const reuse = CHECKPOINT_REUSE_MS[reason];
	if (reuse > 0) {
		const since = new Date(ctx.now().getTime() - reuse).toISOString();
		const recent = await ctx.dbs.content
			.prepare(
				"SELECT id, state, started_at FROM backup_runs WHERE site_id = ?1 AND source = 'pre-restore' AND reason = ?2 AND state <> 'failed' AND started_at >= ?3 ORDER BY started_at DESC LIMIT 1"
			)
			.bind(siteId, reason, since)
			.first<{ id: string; state: string; started_at: string }>();
		if (recent && !(await siteChangedSince(ctx.dbs.content, siteId, recent.started_at)))
			return recent.state === 'running' ? advanceRun(ctx, recent.id, budget) : getRun(ctx.dbs.content, siteId, recent.id);
	}
	// La destination est vérifiée avant de créer le point : une erreur de réglage ne laisse rien derrière elle.
	await ctx.store(siteId, 'r2');
	const run = await insertRun(ctx, {
		siteId,
		target: 'r2',
		source: 'pre-restore',
		reason,
		userId,
		kind: 'backup',
		mode: 'incremental',
		snapshotId: newSnapshotId(ctx.now()),
		phase: 'data',
		// Une sauvegarde déjà en cours ne doit pas empêcher de protéger le site avant le changement.
		allowBusy: true
	});
	return advanceRun(ctx, run.id, budget);
}

/**
 * Point de restauration avant de supprimer ou de remplacer des fichiers de la médiathèque : chacun
 * est copié dans le point avant de disparaître. Un fichier arrivé après le point n'y figure pas :
 * restaurer le point ne le ramènerait pas, il n'y a rien à copier.
 */
export async function protectFiles(
	ctx: BackupContext,
	siteId: string,
	keys: readonly string[],
	userId: string | null,
	budget: Budget = checkpointBudget()
): Promise<BackupRun | null> {
	const run = await takeCheckpoint(ctx, siteId, 'delete', userId, budget);
	if (!run || run.state === 'failed') return run;
	for (const key of keys) await preserveFile(ctx, run.id, key);
	return run;
}
