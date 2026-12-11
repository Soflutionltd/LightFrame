import type { LayoutServerLoad } from './$types';
import { getServerD1, getServerDb, hasD1 } from '#lib/db/server.js';
import { readPreferences } from '#lib/server/user-preferences.js';
import { DEFAULT_PREFERENCES } from '#lib/utils/user-preferences.js';
import { requireSiteAccess, roleAtLeast, type SiteRole } from '#lib/server/site-access.js';
import { isSiteInstance } from '#lib/server/site-loader.js';
import { EXTENSION_IDS, type ExtensionId } from '#lib/extensions/index.js';
import type { LinkedScreen } from '#lib/extensions/linked-screens.js';
import { builtInExtensionMetadata, trashedBuiltInExtensions } from '#lib/server/site-extensions.js';
import type { SidebarCollection } from '#lib/utils/collections.js';
import { getLocale } from '#lib/i18n.js';
import { installedNotes } from '#lib/release-notes/index.js';
import { installedAt, installedVersion, loadAdminUpdateSummary } from '#lib/server/updates.js';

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
	let extensionMetadata: Partial<Record<ExtensionId, { installedAt: string }>> = {};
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
		extensionMetadata = builtInExtensionMetadata(site);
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
	const locale = getLocale();
	const installed = installedVersion();
	const installedDate = await installedAt();
	const releaseNotes = installedNotes(installed, locale);
	const whatsNewUnseen =
		Boolean(db) && typeof userId === 'string' && releaseNotes[0]?.version === installed && preferences.whatsNewSeen !== installed;

	// Vérification légère des mises à jour envoyée en streaming (0 ms sur le rendu initial).
	const canUpdateInstance = isSiteInstance() && siteRole !== null && roleAtLeast(siteRole, 'admin');
	const updateSummary = canUpdateInstance
		? loadAdminUpdateSummary({ canUpdate: true, writable: hasD1(), locale })
		: Promise.resolve(null);

	return {
		preferences,
		installedVersion: installed,
		installedAt: installedDate,
		releaseNotes,
		whatsNewUnseen,
		updateSummary,
		siteName,
		siteSlug,
		siteRole,
		siteStaging,
		extensions,
		trashedExtensions,
		extensionMetadata,
		sidebarHiddenExtensions,
		linkedScreens,
		sidebarCollections,
		monoSite: Boolean(parentData.monoSite)
	};
};
