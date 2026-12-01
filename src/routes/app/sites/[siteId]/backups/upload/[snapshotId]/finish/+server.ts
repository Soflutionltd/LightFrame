/**
 * Fin de l'envoi d'une archive : le manifeste est validé et écrit en dernier, la sauvegarde
 * devient restaurable.
 */
import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { backupErrorText } from '#lib/backup-errors.js';
import { backupContext, BackupUnavailableError } from '#lib/server/backup/context.js';
import { encodeBackupError } from '#lib/server/backup/errors.js';
import { isSnapshotId } from '#lib/server/backup/format.js';
import { finishUpload } from '#lib/server/backup/runs.js';
import { requireSiteAccess } from '#lib/server/site-access.js';
import { m } from '#lib/paraglide/messages.js';

export const POST: RequestHandler = async (event) => {
	const { site } = await requireSiteAccess(event, event.params.siteId, 'owner');
	if (!isSnapshotId(event.params.snapshotId)) error(400, m.bk_err_not_backup());
	let store;
	try {
		store = await backupContext().store(site.id, 'r2');
	} catch (cause) {
		if (cause instanceof BackupUnavailableError) error(503, m.bk_unavailable());
		throw cause;
	}
	try {
		const manifest = await finishUpload(store, event.params.snapshotId, await event.request.text());
		return json({ snapshotId: manifest.snapshotId, siteName: manifest.site.name, createdAt: manifest.createdAt });
	} catch (cause) {
		if (cause instanceof Error) error(400, backupErrorText(encodeBackupError(cause)));
		throw cause;
	}
};
