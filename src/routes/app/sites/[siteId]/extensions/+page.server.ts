/**
 * LIGHTFRAME — Extensions du site, façon WordPress : Lightframe en tête (version, mise à jour,
 * réglage automatique), puis les extensions à activer ou désactiver.
 * Désactiver masque les écrans, widgets et pages publiques de l'extension ; ses données restent en base.
 */
import { fail } from '@sveltejs/kit';
import type { Actions, PageServerLoad, RequestEvent } from './$types';
import { hasD1 } from '#lib/db/server.js';
import { isSupabaseConfigured } from '#lib/supabase/client.js';
import { requireSiteAccess, roleAtLeast } from '#lib/server/site-access.js';
import { isSiteInstance } from '#lib/server/site-loader.js';
import { setSiteExtension } from '#lib/server/site-extensions.js';
import {
	fetchLatestRelease,
	getAutoUpdate,
	installedVersion,
	instanceSlug,
	listUpdateRuns,
	rememberPublicOrigin,
	requestUpdate,
	setAutoUpdate,
	updateMode,
	type LatestRelease,
	type UpdateMode,
	type UpdateRun
} from '#lib/server/updates.js';
import { EXTENSIONS } from '#lib/extensions/index.js';
import { getLocale, locales } from '#lib/i18n.js';
import { localizeNotes, parseReleaseNotes, type LocalizedReleaseNotes } from '#lib/release-notes/index.js';
import { selfHostedUpdatePolicy, updateKind, updatePolicy } from '#lib/utils/semver.js';
import { m } from '#lib/paraglide/messages.js';

function message(error: unknown): string {
	return error instanceof Error ? error.message : String(error);
}

/**
 * Une mise à jour touche toute l'instance : sur l'instance produit, partagée
 * entre clients, aucun propriétaire de site ne doit pouvoir la déclencher.
 */
async function canManageUpdates(event: RequestEvent): Promise<boolean> {
	if (!isSiteInstance()) return false;
	await requireSiteAccess(event, event.params.siteId, 'admin');
	return true;
}

export interface UpdateInfo {
	latest: LatestRelease | null;
	/** Nouveautés de la version disponible, dans la langue de l'administrateur ; null si elle n'en a pas de rédigées. */
	latestNotes: LocalizedReleaseNotes | null;
	latestError: string | null;
	kind: ReturnType<typeof updateKind>;
	policy: ReturnType<typeof updatePolicy>;
	runs: UpdateRun[];
}

/** Version publiée et historique, lus en parallèle (service de la flotte ou manifeste signé) ; ne rejette jamais. */
async function loadUpdateInfo(installed: string, autoUpdate: boolean, mode: UpdateMode): Promise<UpdateInfo> {
	try {
		const [latest, runs] = await Promise.all([fetchLatestRelease(), listUpdateRuns()]);
		const notes = parseReleaseNotes(latest.highlights, locales);
		return {
			latest,
			latestNotes: notes ? localizeNotes(notes, getLocale()) : null,
			latestError: null,
			kind: updateKind(installed, latest.version),
			policy: (mode === 'fleet' ? updatePolicy : selfHostedUpdatePolicy)(installed, latest.version, autoUpdate),
			runs
		};
	} catch (error) {
		return { latest: null, latestNotes: null, latestError: message(error), kind: null, policy: 'none', runs: [] };
	}
}

export const load: PageServerLoad = async ({ parent, url }) => {
	const { siteRole } = await parent();
	const installed = installedVersion();
	const autoUpdate = await getAutoUpdate();
	const inFleet = instanceSlug() !== null;
	const mode = updateMode();
	const canUpdate = isSiteInstance() && siteRole !== null && roleAtLeast(siteRole, 'admin');
	// Une instance auto-hébergée contrôle sa nouvelle version à cette adresse après une mise à jour.
	if (mode === 'self' && canUpdate) await rememberPublicOrigin(url.origin);

	return {
		catalog: EXTENSIONS.map(({ id, name, description }) => ({ id, name, description })),
		canManage: siteRole !== null && roleAtLeast(siteRole, 'owner'),
		canUpdate,
		writable: hasD1() || isSupabaseConfigured,
		installed,
		autoUpdate,
		inFleet,
		updateMode: mode,
		// Envoyé après l'affichage : la page n'attend pas GitHub.
		updates: loadUpdateInfo(installed, autoUpdate, mode)
	};
};

export const actions: Actions = {
	setExtension: setSiteExtension,

	setAuto: async (event) => {
		if (!(await canManageUpdates(event))) {
			return fail(403, { message: m.upd_err_not_here() });
		}
		const form = await event.request.formData();
		await setAutoUpdate(form.get('enabled') === 'on');
		return { saved: true };
	},

	update: async (event) => {
		if (!(await canManageUpdates(event))) {
			return fail(403, { message: m.upd_err_not_here() });
		}
		try {
			// Toujours la dernière version publiée, relue côté serveur : le formulaire ne choisit rien.
			const latest = await fetchLatestRelease();
			if (!updateKind(installedVersion(), latest.version)) {
				return fail(400, { message: m.upd_err_up_to_date() });
			}
			await requestUpdate(latest.version, event.url.origin);
			return { requested: latest.version };
		} catch (error) {
			return fail(502, { message: message(error) });
		}
	}
};
