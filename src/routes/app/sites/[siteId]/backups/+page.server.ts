/**
 * LIGHTFRAME - Sauvegardes du site (admin) : réglages, lancement, historique et restauration.
 * Réservé au propriétaire du site : une sauvegarde contient les mots de passe hachés et les secrets
 * de double authentification de ses membres, qu'un administrateur n'a pas à lire.
 */
import { env } from 'cloudflare:workers';
import { fail } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { backupContext, instanceSecret, BackupUnavailableError } from '#lib/server/backup/context.js';
import { isSnapshotId, type BackupTarget } from '#lib/server/backup/format.js';
import { encodeBackupError } from '#lib/server/backup/errors.js';
import { cancelSiteRuns, listRuns, startBackup, startRestore } from '#lib/server/backup/runs.js';
import { getBackupSettings, saveBackupSettings, BackupSettingsError, DEFAULT_SETTINGS } from '#lib/server/backup/settings.js';
import { isEmailConfigured } from '#lib/server/email.js';
import { requireSiteAccess } from '#lib/server/site-access.js';
import { backupErrorText } from '#lib/backup-errors.js';
import { m } from '#lib/paraglide/messages.js';

/** Message montré à l'administrateur, dans sa langue pour une erreur connue. */
function actionError(cause: unknown): string {
	if (!(cause instanceof Error)) throw cause;
	return backupErrorText(encodeBackupError(cause));
}

const SETTINGS_ERRORS: Record<BackupSettingsError['code'], () => string> = {
	frequency: m.bk_err_frequency,
	keep: m.bk_err_keep,
	endpoint: m.bk_err_endpoint,
	bucket: m.bk_err_bucket,
	credentials: m.bk_err_credentials,
	email: m.bk_err_email
};

function targetOf(value: FormDataEntryValue | null): BackupTarget | null {
	return value === 'r2' || value === 's3' ? value : null;
}

export const load: PageServerLoad = async (event) => {
	const { site } = await requireSiteAccess(event, event.params.siteId, 'owner');
	let ctx;
	try {
		ctx = backupContext();
	} catch (cause) {
		if (!(cause instanceof BackupUnavailableError)) throw cause;
		return { available: false as const, settings: DEFAULT_SETTINGS, runs: [], emailConfigured: false, siteName: site.name };
	}
	return {
		available: true as const,
		settings: await getBackupSettings(ctx.dbs.content, site.id),
		runs: await listRuns(ctx.dbs.content, site.id),
		emailConfigured: await isEmailConfigured(env),
		siteName: site.name
	};
};

export const actions: Actions = {
	settings: async (event) => {
		const { site } = await requireSiteAccess(event, event.params.siteId, 'owner');
		const form = await event.request.formData();
		const text = (name: string) => String(form.get(name) ?? '');
		try {
			const ctx = backupContext();
			await saveBackupSettings(
				ctx.dbs.content,
				site.id,
				{
					frequency: text('frequency'),
					fullFrequency: text('fullFrequency'),
					keepCount: Number(text('keepCount')),
					checkpointsEnabled: form.get('checkpointsEnabled') === 'on',
					r2Enabled: form.get('r2Enabled') === 'on',
					s3Enabled: form.get('s3Enabled') === 'on',
					s3Endpoint: text('s3Endpoint'),
					s3Region: text('s3Region'),
					s3Bucket: text('s3Bucket'),
					s3Prefix: text('s3Prefix'),
					s3AccessKeyId: text('s3AccessKeyId'),
					s3Secret: text('s3Secret'),
					notifyEmail: text('notifyEmail')
				},
				instanceSecret()
			);
		} catch (cause) {
			if (cause instanceof BackupSettingsError) return fail(400, { action: 'settings' as const, error: SETTINGS_ERRORS[cause.code]() });
			return fail(400, { action: 'settings' as const, error: actionError(cause) });
		}
		return { action: 'settings' as const, saved: true };
	},

	/** Écrit puis retire un petit objet : les droits d'écriture et de suppression sont vérifiés pour de vrai. */
	test: async (event) => {
		const { site } = await requireSiteAccess(event, event.params.siteId, 'owner');
		try {
			const store = await backupContext().store(site.id, 's3');
			const probe = `lightframe-test-${crypto.randomUUID()}.txt`;
			await store.put(probe, 'lightframe', { contentType: 'text/plain' });
			await store.delete([probe]);
		} catch (cause) {
			return fail(400, { action: 'test' as const, error: actionError(cause) });
		}
		return { action: 'test' as const, tested: true };
	},

	start: async (event) => {
		const { site, userId } = await requireSiteAccess(event, event.params.siteId, 'owner');
		const form = await event.request.formData();
		const target = targetOf(form.get('target'));
		const mode = form.get('mode');
		if (!target || (mode !== 'full' && mode !== 'incremental')) return fail(400, { action: 'start' as const, error: m.common_invalid_request() });
		try {
			await startBackup(backupContext(), { siteId: site.id, target, source: 'manual', userId, mode });
		} catch (cause) {
			return fail(400, { action: 'start' as const, error: actionError(cause) });
		}
		return { action: 'start' as const, started: true };
	},

	restore: async (event) => {
		const { site, userId } = await requireSiteAccess(event, event.params.siteId, 'owner');
		const form = await event.request.formData();
		const target = targetOf(form.get('target'));
		const snapshotId = String(form.get('snapshotId') ?? '');
		if (!target || !isSnapshotId(snapshotId) || form.get('confirm') !== 'on') {
			return fail(400, { action: 'restore' as const, error: m.bk_err_confirm() });
		}
		try {
			await startRestore(backupContext(), { siteId: site.id, target, snapshotId, userId });
		} catch (cause) {
			return fail(400, { action: 'restore' as const, error: actionError(cause) });
		}
		return { action: 'restore' as const, started: true };
	},

	cancel: async (event) => {
		const { site } = await requireSiteAccess(event, event.params.siteId, 'owner');
		try {
			// Toutes les exécutions du site : une sauvegarde préalable restée seule ne le bloque pas.
			await cancelSiteRuns(backupContext(), site.id);
		} catch (cause) {
			return fail(400, { action: 'cancel' as const, error: actionError(cause) });
		}
		return { action: 'cancel' as const, cancelled: true };
	}
};
