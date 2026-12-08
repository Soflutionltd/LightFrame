/**
 * Avance d'une étape les sauvegardes et restaurations en cours du site, puis rend l'historique.
 * La page d'admin l'appelle tant qu'une exécution tourne : c'est elle qui la fait progresser
 * entre deux passages de la tâche horaire.
 */
import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { backupContext, interactiveBudget, BackupUnavailableError } from '#lib/server/backup/context.js';
import { advanceRun, advancesWithRestore, listRuns } from '#lib/server/backup/runs.js';
import { requireSiteAccess } from '#lib/server/site-access.js';
import { m } from '#lib/paraglide/messages.js';

export const POST: RequestHandler = async (event) => {
	const { site } = await requireSiteAccess(event, event.params.siteId, 'owner');
	let ctx;
	try {
		ctx = backupContext();
	} catch (cause) {
		if (cause instanceof BackupUnavailableError) error(503, m.bk_unavailable());
		throw cause;
	}
	const budget = interactiveBudget();
	for (const run of await listRuns(ctx.dbs.content, site.id)) {
		// La sauvegarde faite avant une restauration avance avec elle.
		if (run.state === 'running' && !advancesWithRestore(run)) await advanceRun(ctx, run.id, budget);
	}
	return json({ runs: await listRuns(ctx.dbs.content, site.id) });
};
