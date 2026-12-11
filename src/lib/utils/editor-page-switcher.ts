/**
 * LIGHTFRAME — Organisation des pages affichées dans le sélecteur de l'éditeur.
 * Met en tête les pages présentes dans le menu principal (dans l'ordre du menu),
 * suivies des autres pages du site.
 */
import type { Menu, MenuItem } from '#lib/types/content.js';
import type { PageStatus } from '#lib/types/index.js';

export interface EditorNavPage {
	id: string;
	title: string;
	slug: string;
	isHomepage: boolean;
	status: PageStatus;
}

export interface EditorNavMenuPage extends EditorNavPage {
	/** Libellé dans le menu s'il diffère du titre de la page. */
	menuLabel: string | null;
}

export interface EditorNavGroups {
	menuPages: EditorNavMenuPage[];
	otherPages: EditorNavPage[];
}

/** Normalise un chemin interne (`/` -> `''`, `/oeuvres/` -> `'oeuvres'`), ou `null` si lien externe/ancre. */
export function normalizeInternalPath(rawUrl: string): string | null {
	const trimmed = rawUrl.trim();
	if (!trimmed) return null;
	if (/^(https?:|mailto:|tel:|javascript:|#)/i.test(trimmed)) return null;
	const withoutQuery = trimmed.split(/[?#]/, 1)[0] ?? '';
	if (!withoutQuery.startsWith('/')) return null;
	const cleaned = withoutQuery.replace(/^\/+|\/+$/g, '');
	try {
		return decodeURIComponent(cleaned).toLowerCase();
	} catch {
		return cleaned.toLowerCase();
	}
}

function normalizePageSlug(page: EditorNavPage): string {
	if (page.isHomepage) return '';
	return page.slug.trim().replace(/^\/+|\/+$/g, '').toLowerCase();
}

function flattenMenuItems(items: MenuItem[]): MenuItem[] {
	const result: MenuItem[] = [];
	const walk = (list: MenuItem[]) => {
		for (const item of list) {
			result.push(item);
			if (item.children?.length) walk(item.children);
		}
	};
	walk(items);
	return result;
}

export function buildEditorPageGroups(
	pages: EditorNavPage[],
	menus: Array<Pick<Menu, 'slug' | 'items'>>
): EditorNavGroups {
	const visiblePages = pages.filter((page) => !page.slug.startsWith('_part_'));
	const bySlug = new Map<string, EditorNavPage>();
	for (const page of visiblePages) {
		const key = normalizePageSlug(page);
		if (!bySlug.has(key)) bySlug.set(key, page);
	}

	const primaryMenu = menus.find((menu) => menu.slug === 'primary') ?? menus[0] ?? null;
	const seen = new Set<string>();
	const menuPages: EditorNavMenuPage[] = [];

	if (primaryMenu) {
		for (const item of flattenMenuItems(primaryMenu.items ?? [])) {
			const path = normalizeInternalPath(item.url ?? '');
			if (path === null) continue;
			const matched = bySlug.get(path);
			if (!matched || seen.has(matched.id)) continue;
			seen.add(matched.id);
			const cleanLabel = item.label.trim();
			const sameTitle = cleanLabel.toLowerCase() === matched.title.trim().toLowerCase();
			menuPages.push({
				...matched,
				menuLabel: cleanLabel && !sameTitle ? cleanLabel : null
			});
		}
	}

	const otherPages = visiblePages
		.filter((page) => !seen.has(page.id))
		.sort((a, b) => {
			if (a.isHomepage !== b.isHomepage) return a.isHomepage ? -1 : 1;
			return a.title.localeCompare(b.title, undefined, { sensitivity: 'base' });
		});

	return { menuPages, otherPages };
}

function normalizeSearch(value: string): string {
	return value
		.normalize('NFD')
		.replace(/\p{Diacritic}/gu, '')
		.toLowerCase()
		.trim();
}

export function matchesEditorNavQuery(
	entry: { title: string; slug?: string; menuLabel?: string | null },
	rawQuery: string
): boolean {
	const query = normalizeSearch(rawQuery);
	if (!query) return true;
	return (
		normalizeSearch(entry.title).includes(query) ||
		normalizeSearch(entry.slug ?? '').includes(query) ||
		(entry.menuLabel ? normalizeSearch(entry.menuLabel).includes(query) : false)
	);
}
