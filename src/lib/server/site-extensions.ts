/**
 * LIGHTFRAME — Activation d'une extension intégrée sur un site (pages Extensions et Ajouter une extension),
 * mise à la corbeille réversible (« Supprimées »), suppression définitive de la corbeille,
 * et présence de son sous-menu dans la barre latérale. Réservé au propriétaire.
 */

import { fail, type RequestEvent } from '@sveltejs/kit';
import { getServerDb, hasD1 } from '#lib/db/server.js';
import { hasExtension, isExtensionId, parseExtensions, type ExtensionId } from '#lib/extensions/index.js';
import { withExtensionSidebar } from '#lib/extensions/sidebar.js';
import { m } from '#lib/paraglide/messages.js';
import type { Site, SiteSettings } from '#lib/types/site.js';
import { requireSiteAccess } from './site-access';

/** Extensions intégrées présentes dans la corbeille du site (valides et non actives). */
export function trashedBuiltInExtensions(site: Pick<Site, 'extensions' | 'settings'>): ExtensionId[] {
	const raw = site.settings?.trashedExtensions;
	if (!Array.isArray(raw)) return [];
	return parseExtensions(raw).filter((id) => !hasExtension(site.extensions, id));
}

function withTrashedExtensions(settings: SiteSettings | undefined, trashed: ExtensionId[]): SiteSettings {
	const next: SiteSettings = { ...(settings ?? {}) };
	if (trashed.length > 0) {
		next.trashedExtensions = trashed;
	} else {
		delete next.trashedExtensions;
	}
	return next;
}

export async function setSiteExtension({ request, params, locals }: RequestEvent<{ siteId: string }>) {
	if (!hasD1()) {
		return fail(503, { message: m.common_db_unavailable() });
	}
	const { site } = await requireSiteAccess({ locals }, params.siteId, 'admin');

	const form = await request.formData();
	const id = form.get('id');
	const enabled = form.get('enabled');
	if (!isExtensionId(id) || (enabled !== '1' && enabled !== '0')) {
		return fail(400, { message: m.common_invalid_request() });
	}

	const wasActive = hasExtension(site.extensions, id);
	const currentTrashed = trashedBuiltInExtensions(site);
	const wasTrashed = currentTrashed.includes(id);

	const nextExtensions = enabled === '1' ? parseExtensions([...site.extensions, id]) : site.extensions.filter((active) => active !== id);
	const nextTrashed =
		enabled === '1'
			? currentTrashed.filter((entry) => entry !== id)
			: wasActive
				? parseExtensions([...currentTrashed, id])
				: currentTrashed;

	// Activée ou désactivée, l'extension retrouve le réglage par défaut : affichée dans la barre latérale.
	await getServerDb().updateSite(site.id, {
		extensions: nextExtensions,
		sidebar_hidden_extensions: withExtensionSidebar(site.sidebar_hidden_extensions, id, true),
		settings: withTrashedExtensions(site.settings, nextTrashed)
	});

	if (enabled === '0' && wasActive) return { success: true, movedToTrashId: id };
	if (enabled === '1' && wasTrashed) return { success: true, restoredId: id };
	return { success: true };
}

/** Retire définitivement une extension intégrée de l'onglet « Supprimées » (sans toucher aux données métier en base). */
export async function deleteExtensionFromTrash({ request, params, locals }: RequestEvent<{ siteId: string }>) {
	if (!hasD1()) {
		return fail(503, { message: m.common_db_unavailable() });
	}
	const { site } = await requireSiteAccess({ locals }, params.siteId, 'admin');

	const form = await request.formData();
	const id = form.get('id');
	const currentTrashed = trashedBuiltInExtensions(site);
	if (!isExtensionId(id) || !currentTrashed.includes(id)) {
		return fail(400, { message: m.common_invalid_request() });
	}

	const nextTrashed = currentTrashed.filter((entry) => entry !== id);
	await getServerDb().updateSite(site.id, {
		settings: withTrashedExtensions(site.settings, nextTrashed)
	});
	return { success: true, deletedForeverId: id };
}

/** Affiche ou masque le sous-menu d'une extension active dans la barre latérale. */
export async function setSiteExtensionSidebar({ request, params, locals }: RequestEvent<{ siteId: string }>) {
	if (!hasD1()) {
		return fail(503, { message: m.common_db_unavailable() });
	}
	const { site } = await requireSiteAccess({ locals }, params.siteId, 'admin');

	const form = await request.formData();
	const id = form.get('id');
	const shown = form.get('shown');
	if (!isExtensionId(id) || !hasExtension(site.extensions, id) || (shown !== '1' && shown !== '0')) {
		return fail(400, { message: m.common_invalid_request() });
	}

	await getServerDb().updateSite(site.id, {
		sidebar_hidden_extensions: withExtensionSidebar(site.sidebar_hidden_extensions, id, shown === '1')
	});
	return { success: true };
}
