/**
 * Lignes d'une table du site, pour l'archive assemblée par le navigateur.
 */
import { error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { backupContext, BackupUnavailableError } from '#lib/server/backup/context.js';
import { BACKUP_TABLES } from '#lib/server/backup/format.js';
import { readTable } from '#lib/server/backup/snapshot.js';
import { requireSiteAccess } from '#lib/server/site-access.js';
import { m } from '#lib/paraglide/messages.js';

export const GET: RequestHandler = async (event) => {
	const { site } = await requireSiteAccess(event, event.params.siteId, 'owner');
	const spec = BACKUP_TABLES.find((table) => table.name === event.params.table);
	if (!spec) error(404, m.common_invalid_request());
	let ctx;
	try {
		ctx = backupContext();
	} catch (cause) {
		if (cause instanceof BackupUnavailableError) error(503, m.bk_unavailable());
		throw cause;
	}
	return new Response(JSON.stringify(await readTable(ctx.dbs, site.id, spec)), {
		headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'private, no-store' }
	});
};
