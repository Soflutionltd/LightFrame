/**
 * LIGHTFRAME — Sauvegardes programmées : appelé chaque heure par la tâche planifiée du Worker.
 *
 * Reprend d'abord les exécutions en cours, puis lance les sauvegardes arrivées à échéance :
 * une complète quand la sienne est due (elle vaut aussi pour l'incrémentale), sinon une incrémentale.
 */
import { encodeBackupError } from './errors.js';
import type { BackupMode, BackupTarget } from './format.js';
import { advanceRun, advancesWithRestore, listRunningRuns, recordFailedStart, startBackup, BackupBusyError, type BackupContext, type BackupRun, type Budget } from './runs.js';
import type { BackupFrequency, FullFrequency } from './settings.js';

const HOUR = 3_600_000;
const PERIOD: Record<Exclude<BackupFrequency | FullFrequency, 'off'>, number> = {
	hourly: HOUR,
	daily: 24 * HOUR,
	weekly: 7 * 24 * HOUR,
	monthly: 30 * 24 * HOUR
};
/** La tâche passe une fois par heure, à quelques secondes près : sans cette marge, une échéance glisserait d'une heure par jour. */
const SLACK = HOUR / 2;

/**
 * Fréquence des complètes réellement appliquée : des incrémentales sans complète programmée
 * s'ajouteraient sans fin à la même complète, jamais retirée. Une complète mensuelle plafonne le stockage.
 */
export function effectiveFullFrequency(full: FullFrequency, incremental: BackupFrequency): FullFrequency {
	return full === 'off' && incremental !== 'off' ? 'monthly' : full;
}

export function isDue(frequency: BackupFrequency | FullFrequency, lastStartedAt: string | null, now: Date): boolean {
	if (frequency === 'off') return false;
	if (!lastStartedAt) return true;
	return now.getTime() - Date.parse(lastStartedAt) >= PERIOD[frequency] - SLACK;
}

type ScheduleRow = { site_id: string; incremental_frequency: BackupFrequency; full_frequency: FullFrequency; r2_enabled: number; s3_enabled: number };

export interface ScheduleReport {
	advanced: number;
	started: number;
	failed: BackupRun[];
}

export async function runScheduledBackups(ctx: BackupContext, budget: Budget): Promise<ScheduleReport> {
	const report: ScheduleReport = { advanced: 0, started: 0, failed: [] };
	const db = ctx.dbs.content;
	const noteOutcome = (run: BackupRun | null) => {
		if (run?.state === 'failed' && run.source === 'schedule') report.failed.push(run);
	};

	for (const run of await listRunningRuns(db)) {
		// La sauvegarde faite avant une restauration avance avec la restauration qui l'a lancée.
		if (advancesWithRestore(run)) continue;
		noteOutcome(await advanceRun(ctx, run.id, budget));
		report.advanced += 1;
	}

	const { results } = await db
		.prepare("SELECT site_id, incremental_frequency, full_frequency, r2_enabled, s3_enabled FROM backup_settings WHERE incremental_frequency <> 'off' OR full_frequency <> 'off'")
		.all<ScheduleRow>();
	for (const settings of results ?? []) {
		const targets: BackupTarget[] = [...(settings.r2_enabled ? ['r2' as const] : []), ...(settings.s3_enabled ? ['s3' as const] : [])];
		for (const target of targets) {
			const last = await db
				.prepare(
					"SELECT started_at FROM backup_runs WHERE site_id = ?1 AND target = ?2 AND kind = 'backup' AND source = 'schedule' ORDER BY started_at DESC LIMIT 1"
				)
				.bind(settings.site_id, target)
				.first<{ started_at: string }>();
			// Une complète lancée à la main repousse aussi la prochaine complète programmée.
			const lastFull = await db
				.prepare(
					"SELECT started_at FROM backup_runs WHERE site_id = ?1 AND target = ?2 AND kind = 'backup' AND mode = 'full' AND source IN ('schedule', 'manual') ORDER BY started_at DESC LIMIT 1"
				)
				.bind(settings.site_id, target)
				.first<{ started_at: string }>();
			const now = ctx.now();
			const mode: BackupMode | null = isDue(effectiveFullFrequency(settings.full_frequency, settings.incremental_frequency), lastFull?.started_at ?? null, now)
				? 'full'
				: isDue(settings.incremental_frequency, last?.started_at ?? null, now)
					? 'incremental'
					: null;
			if (!mode) continue;
			const input = { siteId: settings.site_id, target, source: 'schedule' as const, userId: null, mode };
			try {
				const run = await startBackup(ctx, input);
				report.started += 1;
				noteOutcome(await advanceRun(ctx, run.id, budget));
			} catch (cause) {
				// Une exécution occupe déjà le site : cette destination attendra l'heure suivante.
				if (cause instanceof BackupBusyError) continue;
				noteOutcome(await recordFailedStart(ctx, input, encodeBackupError(cause)));
			}
		}
	}
	return report;
}
