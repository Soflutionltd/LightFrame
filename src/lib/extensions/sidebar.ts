/**
 * LIGHTFRAME — Ce que la barre latérale montre des extensions et des écrans reliés.
 *
 * Une extension active ou un écran relié s'affiche dans la rubrique « Extensions » sauf s'il en a
 * été retiré (colonne `sites.sidebar_hidden_extensions`, migration 0045 ; champ `sidebar: false`
 * d'un écran relié). Masqué, il reste entièrement utilisable : pages, commandes ⌘K, raccourcis.
 */

import type { ExtensionId } from './index.js';
import { activeLinkedScreens, isLinkedScreenTrashed, type LinkedScreen } from './linked-screens.js';

/** Extensions dont le sous-menu figure dans la barre latérale : actives et non masquées. */
export function sidebarExtensions(active: readonly ExtensionId[], hidden: readonly ExtensionId[]): ExtensionId[] {
	return active.filter((id) => !hidden.includes(id));
}

/** Extensions actives sans sous-menu dans la barre latérale. */
export function hiddenSidebarExtensions(active: readonly ExtensionId[], hidden: readonly ExtensionId[]): ExtensionId[] {
	return active.filter((id) => hidden.includes(id));
}

/** Liste des extensions masquées après avoir affiché ou masqué l'une d'elles. */
export function withExtensionSidebar(hidden: readonly ExtensionId[], id: ExtensionId, shown: boolean): ExtensionId[] {
	const others = hidden.filter((entry) => entry !== id);
	return shown ? others : [...others, id];
}

export function isLinkedScreenInSidebar(screen: LinkedScreen): boolean {
	return screen.sidebar !== false;
}

/** Écrans reliés actifs qui ont leur lien dans la barre latérale. */
export function sidebarLinkedScreens(screens: readonly LinkedScreen[]): LinkedScreen[] {
	return activeLinkedScreens(screens).filter(isLinkedScreenInSidebar);
}

/**
 * Écrans reliés après avoir affiché ou masqué celui de ce chemin ; `null` si aucun actif n'a ce chemin.
 * Seul l'état masqué est écrit : un écran affiché garde la forme `{ label, path }`.
 */
export function withLinkedScreenSidebar(screens: readonly LinkedScreen[], path: string, shown: boolean): LinkedScreen[] | null {
	if (!screens.some((screen) => screen.path === path && !isLinkedScreenTrashed(screen))) return null;
	return screens.map((screen) => {
		if (screen.path !== path || isLinkedScreenTrashed(screen)) return screen;
		return shown ? { label: screen.label, path: screen.path } : { label: screen.label, path: screen.path, sidebar: false };
	});
}
