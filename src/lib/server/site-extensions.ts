/**
 * LIGHTFRAME — Activation d'une extension sur un site (pages Extensions et Ajouter une extension).
 */

import { fail, type RequestEvent } from '@sveltejs/kit';
import { getServerDb, hasD1 } from '#lib/db/server.js';
import { isSupabaseConfigured } from '#lib/supabase/client.js';
import { isExtensionId, parseExtensions } from '#lib/extensions/index.js';
import { m } from '#lib/paraglide/messages.js';
import { requireSiteAccess } from './site-access';

export async function setSiteExtension({ request, params, locals }: RequestEvent<{ siteId: string }>) {
	if (!hasD1() && !isSupabaseConfigured) {
		return fail(503, { message: m.common_db_unavailable() });
	}
	const { site } = await requireSiteAccess({ locals }, params.siteId, 'owner');

	const form = await request.formData();
	const id = form.get('id');
	const enabled = form.get('enabled');
	if (!isExtensionId(id) || (enabled !== '1' && enabled !== '0')) {
		return fail(400, { message: m.common_invalid_request() });
	}

	const next = enabled === '1' ? [...site.extensions, id] : site.extensions.filter((active) => active !== id);
	await getServerDb().updateSite(site.id, { extensions: parseExtensions(next) });
	return { success: true };
}
