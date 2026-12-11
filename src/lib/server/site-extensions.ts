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
import { reportExtensionInstallEvent } from './extension-telemetry.js';
import { requireSiteAccess } from './site-access';

/** Extensions intégrées présentes dans la corbeille du site (valides et non actives). */
export function trashedBuiltInExtensions(site: Pick<Site, 'extensions' | 'settings'>): ExtensionId[] {
	const raw = site.settings?.trashedExtensions;
	if (!Array.isArray(raw)) return [];
	return parseExtensions(raw).filter((id) => !hasExtension(site.extensions, id));
}

/** Dates d'installation enregistrées par extension intégrée sur ce site. */
export function builtInExtensionMetadata(
	site: Pick<Site, 'settings'>
): Partial<Record<ExtensionId, { installedAt: string }>> {
	const raw = site.settings?.extensionMetadata;
	if (!raw || typeof raw !== 'object') return {};
	const cleaned: Partial<Record<ExtensionId, { installedAt: string }>> = {};
	for (const [key, entry] of Object.entries(raw)) {
		if (!isExtensionId(key)) continue;
		if (entry && typeof entry.installedAt === 'string' && !Number.isNaN(Date.parse(entry.installedAt))) {
			cleaned[key] = { installedAt: entry.installedAt };
		}
	}
	return cleaned;
}

function withExtensionSettings(
	settings: SiteSettings | undefined,
	trashed: ExtensionId[],
	metadata: Partial<Record<ExtensionId, { installedAt: string }>>
): SiteSettings {
	const next: SiteSettings = { ...(settings ?? {}) };
	if (trashed.length > 0) {
		next.trashedExtensions = trashed;
	} else {
		delete next.trashedExtensions;
	}
	if (Object.keys(metadata).length > 0) {
		next.extensionMetadata = metadata;
	} else {
		delete next.extensionMetadata;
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

	const nextMetadata = { ...builtInExtensionMetadata(site) };
	if (enabled === '1' && !nextMetadata[id]) {
		nextMetadata[id] = { installedAt: new Date().toISOString() };
	}

	// Activée ou désactivée, l'extension retrouve le réglage par défaut : affichée dans la barre latérale.
	await getServerDb().updateSite(site.id, {
		extensions: nextExtensions,
		sidebar_hidden_extensions: withExtensionSidebar(site.sidebar_hidden_extensions, id, true),
		settings: withExtensionSettings(site.settings, nextTrashed, nextMetadata)
	});

	reportExtensionInstallEvent(site.id, id, enabled === '1' ? 'install' : 'uninstall');

	if (enabled === '0' && wasActive) return { success: true, movedToTrashId: id };
	if (enabled === '1' && wasTrashed) return { success: true, restoredId: id };
	return { success: true };
}

/** Supprime définitivement une extension intégrée de la liste du site (active ou désactivée, sans toucher aux données métier en base). */
export async function deleteExtensionFromTrash({ request, params, locals }: RequestEvent<{ siteId: string }>) {
	if (!hasD1()) {
		return fail(503, { message: m.common_db_unavailable() });
	}
	const { site } = await requireSiteAccess({ locals }, params.siteId, 'admin');

	const form = await request.formData();
	const id = form.get('id');
	const currentTrashed = trashedBuiltInExtensions(site);
	const isActive = isExtensionId(id) && hasExtension(site.extensions, id);
	const isTrashed = isExtensionId(id) && currentTrashed.includes(id);
	if (!isExtensionId(id) || (!isActive && !isTrashed)) {
		return fail(400, { message: m.common_invalid_request() });
	}

	const nextExtensions = site.extensions.filter((active) => active !== id);
	const nextTrashed = currentTrashed.filter((entry) => entry !== id);
	const nextMetadata = { ...builtInExtensionMetadata(site) };
	delete nextMetadata[id];

	await getServerDb().updateSite(site.id, {
		extensions: nextExtensions,
		sidebar_hidden_extensions: withExtensionSidebar(site.sidebar_hidden_extensions, id, true),
		settings: withExtensionSettings(site.settings, nextTrashed, nextMetadata)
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
