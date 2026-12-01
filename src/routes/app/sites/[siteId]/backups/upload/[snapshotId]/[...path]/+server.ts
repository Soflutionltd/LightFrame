/**
 * Réception d'un élément d'une archive envoyée pour restauration : table, liste des fichiers ou
 * fichier. Rangé dans le bucket du site, hors de portée du public, comme une sauvegarde locale.
 */
import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { backupContext, BackupUnavailableError } from '#lib/server/backup/context.js';
import { isSnapshotId } from '#lib/server/backup/format.js';
import { uploadKey } from '#lib/server/backup/runs.js';
import { requireSiteAccess } from '#lib/server/site-access.js';
import { m } from '#lib/paraglide/messages.js';

export const PUT: RequestHandler = async (event) => {
	const { site } = await requireSiteAccess(event, event.params.siteId, 'owner');
	const { snapshotId, path } = event.params;
	const key = isSnapshotId(snapshotId) ? uploadKey(snapshotId, path) : null;
	if (!key) error(400, m.bk_err_not_backup());
	const size = Number(event.request.headers.get('content-length'));
	if (!event.request.body || !Number.isInteger(size) || size < 0) error(411, m.common_invalid_request());
	try {
		const store = await backupContext().store(site.id, 'r2');
		const shared = key.match(/^files\/([0-9a-f]{32})\//);
		if (key.startsWith('files/')) {
			// Les fichiers sont partagés entre sauvegardes : un envoi ne remplace jamais un fichier
			// déjà là, et son contenu doit avoir l'empreinte que son emplacement annonce.
			if (!shared) error(400, m.bk_err_not_backup());
			const present = await store.get(key);
			if (present) {
				await present.body.cancel();
				await event.request.body.cancel();
				return json({ stored: false });
			}
		}
		await store.put(key, event.request.body, {
			size,
			contentType: path.endsWith('.json') ? 'application/json' : 'application/octet-stream',
			md5: shared?.[1]
		});
	} catch (cause) {
		if (cause instanceof BackupUnavailableError) error(503, m.bk_unavailable());
		throw cause;
	}
	return json({ stored: true });
};
