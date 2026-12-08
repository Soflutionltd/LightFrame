import type { LayoutServerLoad } from './$types';
import { getServerD1, getServerDb, hasD1 } from '#lib/db/server.js';
import { readPreferences } from '#lib/server/user-preferences.js';
import { DEFAULT_PREFERENCES } from '#lib/utils/user-preferences.js';
import { requireSiteAccess, type SiteRole } from '#lib/server/site-access.js';
import { EXTENSION_IDS, type ExtensionId } from '#lib/extensions/index.js';
import type { LinkedScreen } from '#lib/extensions/linked-screens.js';
import { trashedBuiltInExtensions } from '#lib/server/site-extensions.js';
import type { SidebarCollection } from '#lib/utils/collections.js';
import { getLocale } from '#lib/i18n.js';
import { installedNotes } from '#lib/release-notes/index.js';
import { installedAt, installedVersion } from '#lib/server/updates.js';

export const load: LayoutServerLoad = async ({ params, locals, parent }) => {
	const parentData = await parent();
	let siteName = 'My Site';
	let siteSlug = '';
	let siteRole: SiteRole | null = null;
	/** Site en préparation : masqué aux moteurs de recherche jusqu'à sa mise en ligne (Réglages). */
	let siteStaging = false;
	// Mode démo (sans base) : toutes les extensions, pour montrer l'ensemble du produit.
	let extensions: ExtensionId[] = [...EXTENSION_IDS];
	let trashedExtensions: ExtensionId[] = [];
	/** Extensions actives sans sous-menu dans la barre latérale (réglage de la page Extensions). */
	let sidebarHiddenExtensions: ExtensionId[] = [];
	let linkedScreens: LinkedScreen[] = [];
	let sidebarCollections: SidebarCollection[] = [];

	if (hasD1()) {
		const { site, role } = await requireSiteAccess({ locals }, params.siteId, 'author');
		siteName = site.name;
		siteSlug = site.slug;
		siteRole = role;
		siteStaging = site.seo_defaults?.noindex === true;
		extensions = site.extensions;
		trashedExtensions = trashedBuiltInExtensions(site);
		sidebarHiddenExtensions = site.sidebar_hidden_extensions;
		linkedScreens = site.linked_screens;
		try {
			const cols = await getServerDb().getCollections(params.siteId);
			sidebarCollections = cols
				.filter((col) => col.in_sidebar)
				.map((col) => ({ id: col.id, name: col.name, slug: col.slug }));
		} catch {
			sidebarCollections = [];
		}
	}

	// Préférences du compte : menu personnalisé, optimisation des images.
	const db = getServerD1();
	const userId = (locals.user as { id?: unknown } | undefined)?.id;
	const preferences = db && typeof userId === 'string' ? await readPreferences(db, userId) : DEFAULT_PREFERENCES;

	// Nouveautés des versions installées ; la fenêtre s'ouvre seule une fois par compte après une mise à jour.
	const installed = installedVersion();
	const installedDate = await installedAt();
	const releaseNotes = installedNotes(installed, getLocale());
	const whatsNewUnseen =
		Boolean(db) && typeof userId === 'string' && releaseNotes[0]?.version === installed && preferences.whatsNewSeen !== installed;

	return {
		preferences,
		installedVersion: installed,
		installedAt: installedDate,
		releaseNotes,
		whatsNewUnseen,
		siteName,
		siteSlug,
		siteRole,
		siteStaging,
		extensions,
		trashedExtensions,
		sidebarHiddenExtensions,
		linkedScreens,
		sidebarCollections,
		monoSite: Boolean(parentData.monoSite)
	};
};
