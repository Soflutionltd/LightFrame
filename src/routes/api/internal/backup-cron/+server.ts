/**
 * Sauvegardes programmées, appelées uniquement par le déclencheur `scheduled` du Worker.
 */
import { env } from 'cloudflare:workers';
import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { backupErrorText } from '#lib/backup-errors.js';
import { backupContext, scheduledBudget, BackupUnavailableError } from '#lib/server/backup/context.js';
import { runScheduledBackups } from '#lib/server/backup/schedule.js';
import { getBackupSettings } from '#lib/server/backup/settings.js';
import { isEmailConfigured, sendBackupFailedEmail } from '#lib/server/email.js';
import { isCronRequest } from '#lib/server/security/cron.js';

export const POST: RequestHandler = async ({ request }) => {
	if (!(await isCronRequest(request))) error(404, 'Not found');
	let ctx;
	try {
		ctx = backupContext();
	} catch (cause) {
		// Instance sans base D1 ou sans bucket : rien à sauvegarder ici.
		if (cause instanceof BackupUnavailableError) return json({ skipped: cause.code });
		throw cause;
	}
	const report = await runScheduledBackups(ctx, scheduledBudget());
	let notified = 0;
	if (await isEmailConfigured(env)) {
		for (const run of report.failed) {
			const { notifyEmail } = await getBackupSettings(ctx.dbs.content, run.siteId);
			if (!notifyEmail) continue;
			const site = await ctx.dbs.content.prepare('SELECT name FROM sites WHERE id = ?1').bind(run.siteId).first<{ name: string }>();
			await sendBackupFailedEmail({ to: notifyEmail, siteName: site?.name ?? run.siteId, target: run.target, reason: backupErrorText(run.error ?? ''), env });
			notified += 1;
		}
	}
	return json({ advanced: report.advanced, started: report.started, failed: report.failed.length, notified });
};
