/**
 * Sauvegardes présentes à une destination : sert à restaurer sur une instance neuve,
 * dont l'historique local est vide.
 */
import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { backupErrorText } from '#lib/backup-errors.js';
import { backupContext, BackupUnavailableError } from '#lib/server/backup/context.js';
import { encodeBackupError } from '#lib/server/backup/errors.js';
import { listSnapshots } from '#lib/server/backup/runs.js';
import { requireSiteAccess } from '#lib/server/site-access.js';
import { m } from '#lib/paraglide/messages.js';

export const GET: RequestHandler = async (event) => {
	const { site } = await requireSiteAccess(event, event.params.siteId, 'owner');
	const target = event.url.searchParams.get('target');
	if (target !== 'r2' && target !== 's3') error(400, m.common_invalid_request());
	try {
		const store = await backupContext().store(site.id, target);
		const snapshots = (await listSnapshots(store)).map(({ snapshotId, createdAt, source, site: origin, files, bytes }) => ({
			snapshotId,
			createdAt,
			source,
			siteName: origin.name,
			files,
			bytes
		}));
		return json({ snapshots }, { headers: { 'cache-control': 'private, no-store' } });
	} catch (cause) {
		if (cause instanceof BackupUnavailableError) error(400, backupErrorText(encodeBackupError(cause)));
		if (cause instanceof Error) error(502, backupErrorText(encodeBackupError(cause)));
		throw cause;
	}
};
