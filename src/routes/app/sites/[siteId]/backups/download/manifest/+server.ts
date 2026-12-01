/**
 * Archive à télécharger : le navigateur l'assemble lui-même. Cette route lui donne le manifeste
 * et la liste des fichiers ; les tables et les fichiers viennent ensuite un par un.
 */
import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { backupContext, BackupUnavailableError } from '#lib/server/backup/context.js';
import { archiveFilename, newSnapshotId, BACKUP_FORMAT, BACKUP_TABLES, BACKUP_VERSION, type BackupManifest } from '#lib/server/backup/format.js';
import { readTable } from '#lib/server/backup/snapshot.js';
import { requireSiteAccess } from '#lib/server/site-access.js';
import { m } from '#lib/paraglide/messages.js';

export const GET: RequestHandler = async (event) => {
	const { site } = await requireSiteAccess(event, event.params.siteId, 'owner');
	let ctx;
	try {
		ctx = backupContext();
	} catch (cause) {
		if (cause instanceof BackupUnavailableError) error(503, m.bk_unavailable());
		throw cause;
	}
	const now = ctx.now();
	const tables: Record<string, number> = {};
	for (const spec of BACKUP_TABLES) tables[spec.name] = (await readTable(ctx.dbs, site.id, spec)).length;
	const files = await ctx.media.list(`${site.id}/`);
	const manifest: BackupManifest = {
		format: BACKUP_FORMAT,
		version: BACKUP_VERSION,
		snapshotId: newSnapshotId(now),
		createdAt: now.toISOString(),
		source: 'manual',
		site: { id: site.id, slug: site.slug, name: site.name },
		tables,
		files: files.length,
		bytes: files.reduce((sum, file) => sum + file.size, 0),
		missing: []
	};
	return json({ manifest, files, filename: archiveFilename(site.slug, now) }, { headers: { 'cache-control': 'private, no-store' } });
};
