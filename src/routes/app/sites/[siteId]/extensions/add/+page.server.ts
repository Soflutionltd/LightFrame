/**
 * LIGHTFRAME — Ajouter une extension : la bibliothèque Lightframe, façon WordPress
 * (Mises en avant, Recommandées, Favorites, recherche).
 */
import { fail } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { getServerD1, hasD1 } from '#lib/db/server.js';
import { requireSiteAccess, roleAtLeast } from '#lib/server/site-access.js';
import { fetchCatalog } from '#lib/server/extension-catalog.js';
import { isCatalogId, type CatalogExtension } from '#lib/extensions/catalog.js';
import { listFavorites, setFavorite } from '#lib/server/extension-favorites.js';
import { setSiteExtension } from '#lib/server/site-extensions.js';
import { isExtensionId } from '#lib/extensions/index.js';
import { getEnvString } from '#lib/server/platform.js';
import { m } from '#lib/paraglide/messages.js';

export const load: PageServerLoad = async ({ parent, locals, params }) => {
	const { siteRole } = await parent();
	const { userId } = await requireSiteAccess({ locals }, params.siteId);

	let catalog: CatalogExtension[] = [];
	let catalogError: string | null = null;
	try {
		catalog = await fetchCatalog();
	} catch (error) {
		catalogError = error instanceof Error ? error.message : String(error);
	}

	const db = getServerD1();
	const directoryUrl = getEnvString('EXTENSION_DIRECTORY_URL') || null;
	return {
		catalog: catalog.map((extension) => ({ ...extension, known: isExtensionId(extension.id) })),
		catalogError,
		directoryUrl,
		favorites: db ? await listFavorites(db, userId) : null,
		canManage: siteRole !== null && roleAtLeast(siteRole, 'admin'),
		writable: hasD1()
	};
};

export const actions: Actions = {
	setExtension: setSiteExtension,

	favorite: async ({ request, params, locals }) => {
		const db = getServerD1();
		if (!db) return fail(503, { message: m.common_db_unavailable() });
		const { userId } = await requireSiteAccess({ locals }, params.siteId);

		const form = await request.formData();
		const id = form.get('id');
		const favorite = form.get('favorite');
		if (!isCatalogId(id) || (favorite !== '1' && favorite !== '0')) {
			return fail(400, { message: m.common_invalid_request() });
		}
		await setFavorite(db, userId, id, favorite === '1');
		return { favorited: true };
	}
};
