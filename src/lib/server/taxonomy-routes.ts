/**
 * LIGHTFRAME — Chargement et actions communs aux pages Catégories et Étiquettes.
 */

import { fail, type RequestEvent } from '@sveltejs/kit';
import { getServerD1 } from '#lib/db/server.js';
import { requireSiteAccess } from './site-access';
import { TaxonomyError, listTerms, removeTerm, renameTerm, type TaxonomyKind } from './taxonomy';
import { roleAtLeast } from '#lib/utils/site-roles.js';
import { m } from '#lib/paraglide/messages.js';

export function taxonomyLoad(kind: TaxonomyKind) {
	return async ({ locals, params }: Pick<RequestEvent<{ siteId: string }>, 'locals' | 'params'>) => {
		const db = getServerD1();
		if (!db) return { terms: [], canEdit: false };
		const { role } = await requireSiteAccess({ locals }, params.siteId, 'author');
		return { terms: await listTerms(db, params.siteId, kind), canEdit: roleAtLeast(role, 'editor') };
	};
}

export function taxonomyActions(kind: TaxonomyKind) {
	const run = async (
		event: RequestEvent<{ siteId: string }>,
		change: (db: NonNullable<ReturnType<typeof getServerD1>>, form: FormData) => Promise<string>
	) => {
		await requireSiteAccess({ locals: event.locals }, event.params.siteId, 'editor');
		const db = getServerD1();
		if (!db) return fail(503, { message: m.common_no_db() });
		try {
			return { done: await change(db, await event.request.formData()) };
		} catch (err) {
			if (err instanceof TaxonomyError) return fail(400, { message: err.message });
			throw err;
		}
	};

	return {
		rename: (event: RequestEvent<{ siteId: string }>) =>
			run(event, async (db, form) => {
				const changed = await renameTerm(db, event.params.siteId, kind, form.get('from'), form.get('to'));
				return changed ? m.taxo_renamed({ count: changed }) : m.taxo_no_change();
			}),
		remove: (event: RequestEvent<{ siteId: string }>) =>
			run(event, async (db, form) => {
				const changed = await removeTerm(db, event.params.siteId, kind, form.get('name'));
				return m.taxo_removed({ count: changed });
			})
	};
}
