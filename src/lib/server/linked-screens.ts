/**
 * LIGHTFRAME — Écrans reliés d'un site (page Extensions) : ajout, mise à la corbeille,
 * restauration, suppression définitive et présence dans la barre latérale (réservés au propriétaire).
 */

import { fail, type RequestEvent } from '@sveltejs/kit';
import { getServerDb, hasD1 } from '#lib/db/server.js';
import {
	isLinkedScreenTrashed,
	LINKED_SCREEN_LABEL_MAX,
	LINKED_SCREEN_PATH_MAX,
	LINKED_SCREENS_MAX,
	LinkedScreenError,
	validateLinkedScreens,
	type LinkedScreen,
	type LinkedScreenIssue
} from '#lib/extensions/linked-screens.js';
import { withLinkedScreenSidebar } from '#lib/extensions/sidebar.js';
import { m } from '#lib/paraglide/messages.js';
import { requireSiteAccess } from './site-access';

const ISSUE_MESSAGES: Record<LinkedScreenIssue, () => string> = {
	not_a_list: () => m.common_invalid_request(),
	not_an_object: () => m.common_invalid_request(),
	label_empty: () => m.extp_linked_err_label_empty(),
	label_too_long: () => m.extp_linked_err_label_too_long({ max: LINKED_SCREEN_LABEL_MAX }),
	label_invalid: () => m.extp_linked_err_label_invalid(),
	path_empty: () => m.extp_linked_err_path_empty(),
	path_too_long: () => m.extp_linked_err_path_too_long({ max: LINKED_SCREEN_PATH_MAX }),
	path_invalid: () => m.extp_linked_err_path_invalid(),
	path_duplicate: () => m.extp_linked_err_path_duplicate(),
	sidebar_invalid: () => m.common_invalid_request(),
	trashed_at_invalid: () => m.common_invalid_request(),
	too_many: () => m.extp_linked_err_too_many({ max: LINKED_SCREENS_MAX })
};

/**
 * Les erreurs de l'ajout (`linkedScreenError`) s'affichent dans son formulaire ; celles d'une action
 * sur un écran de la liste (`linkedListError`), au-dessus de la liste.
 */
export async function addLinkedScreen({ request, params, locals }: RequestEvent<{ siteId: string }>) {
	if (!hasD1()) {
		return fail(503, { linkedScreenError: m.common_db_unavailable() });
	}
	const { site } = await requireSiteAccess({ locals }, params.siteId, 'admin');

	const form = await request.formData();
	const rawPath = form.get('path');
	const trimmedPath = typeof rawPath === 'string' ? rawPath.trim() : rawPath;
	const candidate = { label: form.get('label'), path: trimmedPath };
	try {
		// Si un écran supprimé porte déjà ce chemin, on le remplace par cette version active au lieu de bloquer.
		const withoutTrashedDuplicate = site.linked_screens.filter(
			(screen) => !(isLinkedScreenTrashed(screen) && screen.path === trimmedPath)
		);
		const next = validateLinkedScreens([...withoutTrashedDuplicate, candidate]);
		await getServerDb().updateSite(site.id, { linked_screens: next });
	} catch (error) {
		if (error instanceof LinkedScreenError) return fail(400, { linkedScreenError: ISSUE_MESSAGES[error.issue]() });
		throw error;
	}
	return { success: true };
}

/** Déplace un écran relié actif dans la corbeille (« Supprimées »), récupérable en un clic. */
export async function removeLinkedScreen({ request, params, locals }: RequestEvent<{ siteId: string }>) {
	if (!hasD1()) {
		return fail(503, { linkedListError: m.common_db_unavailable() });
	}
	const { site } = await requireSiteAccess({ locals }, params.siteId, 'admin');

	const form = await request.formData();
	const path = form.get('path');
	const target = site.linked_screens.find((screen) => screen.path === path && !isLinkedScreenTrashed(screen));
	if (!target) {
		return fail(400, { linkedListError: m.common_invalid_request() });
	}
	const trashedAt = new Date().toISOString();
	const next: LinkedScreen[] = site.linked_screens.map((screen) =>
		screen.path === target.path ? { ...screen, trashedAt } : screen
	);
	await getServerDb().updateSite(site.id, { linked_screens: validateLinkedScreens(next) });
	return { success: true, movedToTrash: target.label };
}

/** Restaure en un clic un écran relié depuis la corbeille. */
export async function restoreLinkedScreen({ request, params, locals }: RequestEvent<{ siteId: string }>) {
	if (!hasD1()) {
		return fail(503, { linkedListError: m.common_db_unavailable() });
	}
	const { site } = await requireSiteAccess({ locals }, params.siteId, 'admin');

	const form = await request.formData();
	const path = form.get('path');
	const target = site.linked_screens.find((screen) => screen.path === path && isLinkedScreenTrashed(screen));
	if (!target) {
		return fail(400, { linkedListError: m.common_invalid_request() });
	}
	const next: LinkedScreen[] = site.linked_screens.map((screen) => {
		if (screen.path !== target.path) return screen;
		const restored: LinkedScreen = { label: screen.label, path: screen.path };
		if (screen.sidebar === false) restored.sidebar = false;
		if (screen.aiToolsEndpoint) restored.aiToolsEndpoint = screen.aiToolsEndpoint;
		return restored;
	});
	try {
		await getServerDb().updateSite(site.id, { linked_screens: validateLinkedScreens(next) });
	} catch (error) {
		if (error instanceof LinkedScreenError) return fail(400, { linkedListError: ISSUE_MESSAGES[error.issue]() });
		throw error;
	}
	return { success: true, restored: target.label };
}

/** Supprime définitivement un écran relié déjà présent dans la corbeille. */
export async function deleteLinkedScreenPermanently({ request, params, locals }: RequestEvent<{ siteId: string }>) {
	if (!hasD1()) {
		return fail(503, { linkedListError: m.common_db_unavailable() });
	}
	const { site } = await requireSiteAccess({ locals }, params.siteId, 'admin');

	const form = await request.formData();
	const path = form.get('path');
	const target = site.linked_screens.find((screen) => screen.path === path && isLinkedScreenTrashed(screen));
	if (!target) {
		return fail(400, { linkedListError: m.common_invalid_request() });
	}
	const next = site.linked_screens.filter((screen) => screen.path !== target.path);
	await getServerDb().updateSite(site.id, { linked_screens: validateLinkedScreens(next) });
	return { success: true, deletedForever: target.label };
}

/** Affiche ou masque le lien d'un écran relié actif dans la barre latérale. */
export async function setLinkedScreenSidebar({ request, params, locals }: RequestEvent<{ siteId: string }>) {
	if (!hasD1()) {
		return fail(503, { linkedListError: m.common_db_unavailable() });
	}
	const { site } = await requireSiteAccess({ locals }, params.siteId, 'admin');

	const form = await request.formData();
	const path = form.get('path');
	const shown = form.get('shown');
	const next = typeof path === 'string' && (shown === '1' || shown === '0') ? withLinkedScreenSidebar(site.linked_screens, path, shown === '1') : null;
	if (!next) {
		return fail(400, { linkedListError: m.common_invalid_request() });
	}
	await getServerDb().updateSite(site.id, { linked_screens: validateLinkedScreens(next) });
	return { success: true };
}
