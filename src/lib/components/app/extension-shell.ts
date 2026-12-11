/**
 * LIGHTFRAME — Shared context & navigation helpers for full-screen extension views.
 */
export const EXTENSION_SHELL_CONTEXT = Symbol('lightframe-extension-shell');
export const EXTENSION_AI_DRAWER_CONTEXT = Symbol('lightframe-extension-ai-drawer');

export interface ExtensionAiDrawerControl {
	isOpen: () => boolean;
	toggle: () => void;
}

export interface ExtensionToolbarTab {
	label: string;
	path: string;
	active?: 'exact' | 'default';
}

/**
 * Resolves which tab path is active for `relPath` (relative to the site admin base path).
 * Exact matches win over prefix matches; among prefix matches, the longest path wins
 * (e.g. `/artworks/new` beats `/artworks`).
 */
export function resolveActiveExtensionTab(
	tabs: readonly ExtensionToolbarTab[],
	relPath: string
): string | null {
	const exact = tabs.find((tab) => tab.path === relPath);
	if (exact) return exact.path;

	let best: string | null = null;
	for (const tab of tabs) {
		if (tab.active !== 'default') continue;
		if (relPath.startsWith(`${tab.path}/`) && (best === null || tab.path.length > best.length)) {
			best = tab.path;
		}
	}
	return best;
}
