/**
 * LIGHTFRAME — Préférences d'un compte (module pur, client et serveur).
 */

/** Rubriques de la colonne de gauche : ordre choisi et rubriques masquées (par identifiant). */
export interface SidebarPreferences {
	order: string[];
	hidden: string[];
}

export interface UserPreferences {
	sidebar: SidebarPreferences;
	/** Images JPEG et PNG converties en AVIF ou WebP et réduites à l'envoi. */
	optimizeImages: boolean;
	/** Dernière version dont la fenêtre « Nouveautés » a été montrée à ce compte. */
	whatsNewSeen: string | null;
}

export const DEFAULT_PREFERENCES: UserPreferences = {
	sidebar: { order: [], hidden: [] },
	optimizeImages: true,
	whatsNewSeen: null
};

const VERSION = /^\d+\.\d+\.\d+$/;

/** Numéro de version valide (MAJEUR.MINEUR.CORRECTIF), ou null. */
export function parseSeenVersion(value: unknown): string | null {
	return typeof value === 'string' && VERSION.test(value) ? value : null;
}

/** Le tableau de bord reste toujours visible : on ne peut pas se retirer tout accès au menu. */
export const ALWAYS_SHOWN = 'dashboard';
const ID = /^[a-z][a-z0-9-]{0,39}$/;

function ids(value: unknown): string[] {
	if (!Array.isArray(value)) return [];
	return [...new Set(value.filter((id): id is string => typeof id === 'string' && ID.test(id)))].slice(0, 60);
}

/** Préférences de menu lues d'une valeur non fiable (base, requête) ; invalide = valeurs par défaut. */
export function parseSidebar(value: unknown): SidebarPreferences {
	if (!value || typeof value !== 'object') return { order: [], hidden: [] };
	const raw = value as { order?: unknown; hidden?: unknown };
	return { order: ids(raw.order), hidden: ids(raw.hidden).filter((id) => id !== ALWAYS_SHOWN) };
}

/** Rubriques dans l'ordre choisi ; celles qui n'y figurent pas (nouvelles) gardent leur place d'origine à la suite. */
export function orderSections<T extends { id: string }>(sections: T[], prefs: SidebarPreferences): T[] {
	const rank = new Map(prefs.order.map((id, index) => [id, index]));
	return sections
		.map((section, index) => ({ section, index }))
		.sort((a, b) => (rank.get(a.section.id) ?? prefs.order.length + a.index) - (rank.get(b.section.id) ?? prefs.order.length + b.index))
		.map((entry) => entry.section);
}

/** Rubriques affichées : dans l'ordre choisi, sans les masquées. */
export function visibleSections<T extends { id: string }>(sections: T[], prefs: SidebarPreferences): T[] {
	const hidden = new Set(prefs.hidden);
	return orderSections(sections, prefs).filter((section) => section.id === ALWAYS_SHOWN || !hidden.has(section.id));
}
