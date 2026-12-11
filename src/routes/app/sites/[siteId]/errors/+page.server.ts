/**
 * LIGHTFRAME — Console d'erreurs du site (`/admin/errors` / `/app/sites/[siteId]/errors`).
 * Affiche les erreurs serveur, navigateur et satellites enregistrées dans `site_errors`.
 */
import { fail } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { getServerD1 } from '#lib/db/server.js';
import { requireSiteAccess } from '#lib/server/site-access.js';
import {
	clearResolvedSiteErrors,
	countOpenSiteErrors,
	listSiteErrors,
	resolveAllSiteErrors,
	resolveSiteError,
	type SiteErrorSource
} from '#lib/server/site-errors.js';

export const load: PageServerLoad = async ({ locals, params, url }) => {
	const { site } = await requireSiteAccess({ locals }, params.siteId, 'admin');
	const d1 = getServerD1();
	if (!d1) {
		return { available: false as const, errors: [], openCount: 0, includeResolved: false, source: 'all' as const };
	}

	const includeResolved = url.searchParams.get('resolved') === '1';
	const rawSource = url.searchParams.get('source') ?? 'all';
	const source: SiteErrorSource | 'all' =
		rawSource === 'server' || rawSource === 'client' || rawSource === 'satellite' ? rawSource : 'all';

	const [errors, openCount] = await Promise.all([
		listSiteErrors(d1, site.id, { includeResolved, source, limit: 100 }),
		countOpenSiteErrors(d1, site.id)
	]);

	return {
		available: true as const,
		errors,
		openCount,
		includeResolved,
		source
	};
};

export const actions: Actions = {
	resolve: async ({ locals, params, request }) => {
		const { site } = await requireSiteAccess({ locals }, params.siteId, 'admin');
		const d1 = getServerD1();
		if (!d1) return fail(503, { error: 'Database unavailable.' });
		const form = await request.formData();
		const id = String(form.get('id') ?? '').trim();
		if (!id) return fail(400, { error: 'Missing error id.' });
		await resolveSiteError(d1, site.id, id);
		return { resolved: id };
	},
	resolveAll: async ({ locals, params }) => {
		const { site } = await requireSiteAccess({ locals }, params.siteId, 'admin');
		const d1 = getServerD1();
		if (!d1) return fail(503, { error: 'Database unavailable.' });
		await resolveAllSiteErrors(d1, site.id);
		return { resolvedAll: true };
	},
	clearResolved: async ({ locals, params }) => {
		const { site } = await requireSiteAccess({ locals }, params.siteId, 'admin');
		const d1 = getServerD1();
		if (!d1) return fail(503, { error: 'Database unavailable.' });
		await clearResolvedSiteErrors(d1, site.id);
		return { cleared: true };
	}
};
