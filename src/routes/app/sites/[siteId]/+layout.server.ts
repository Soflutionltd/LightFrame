import type { LayoutServerLoad } from './$types';
import { getServerD1, hasD1 } from '#lib/db/server.js';
import { readPreferences } from '#lib/server/user-preferences.js';
import { DEFAULT_PREFERENCES } from '#lib/utils/user-preferences.js';
import { isSupabaseConfigured } from '#lib/supabase/client.js';
import { requireSiteAccess, type SiteRole } from '#lib/server/site-access.js';
import { EXTENSION_IDS, type ExtensionId } from '#lib/extensions/index.js';
import { getLocale } from '#lib/i18n.js';
import { installedNotes } from '#lib/release-notes/index.js';
import { installedVersion } from '#lib/server/updates.js';

export const load: LayoutServerLoad = async ({ params, locals, parent }) => {
	const parentData = await parent();
	let siteName = 'My Site';
	let siteSlug = '';
	let siteRole: SiteRole | null = null;
	/** Site en préparation : masqué aux moteurs de recherche jusqu'à sa mise en ligne (Réglages). */
	let siteStaging = false;
	// Mode démo (sans base) : toutes les extensions, pour montrer l'ensemble du produit.
	let extensions: ExtensionId[] = [...EXTENSION_IDS];

	if (hasD1() || isSupabaseConfigured) {
		const { site, role } = await requireSiteAccess({ locals }, params.siteId, 'author');
		siteName = site.name;
		siteSlug = site.slug;
		siteRole = role;
		siteStaging = site.seo_defaults?.noindex === true;
		extensions = site.extensions;
	}

	// Préférences du compte : menu personnalisé, optimisation des images.
	const db = getServerD1();
	const userId = (locals.user as { id?: unknown } | undefined)?.id;
	const preferences = db && typeof userId === 'string' ? await readPreferences(db, userId) : DEFAULT_PREFERENCES;

	// Nouveautés des versions installées ; la fenêtre s'ouvre seule une fois par compte après une mise à jour.
	const installed = installedVersion();
	const releaseNotes = installedNotes(installed, getLocale());
	const whatsNewUnseen =
		Boolean(db) && typeof userId === 'string' && releaseNotes[0]?.version === installed && preferences.whatsNewSeen !== installed;

	return {
		preferences,
		installedVersion: installed,
		releaseNotes,
		whatsNewUnseen,
		siteName,
		siteSlug,
		siteRole,
		siteStaging,
		extensions,
		monoSite: Boolean(parentData.monoSite)
	};
};
