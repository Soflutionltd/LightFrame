/**
 * LIGHTFRAME — Liens de menu admis à l'enregistrement, quelle que soit la porte d'entrée
 * (écran Menus, API v1, assistant IA) : page du site, ancre, adresse web, courriel ou téléphone.
 */
import type { MenuItem } from '#lib/supabase/menus.js';
import { safeLinkHref } from '#lib/utils/rich-text.js';
import { isExecutableUrl } from '#lib/utils/safe-href.js';

type LinkLike = Pick<MenuItem, 'url'> & { children?: LinkLike[] };

/** Toutes les adresses d'un menu, sous-menus compris. */
export function menuUrls(items: readonly LinkLike[]): string[] {
	return items.flatMap((item) => [item.url, ...menuUrls(item.children ?? [])]);
}

/**
 * Première adresse refusée dans un menu, sous-menus compris ; `null` si tout est admis.
 * `alreadyStored` : adresses que le menu contenait déjà. Elles ne bloquent pas l'enregistrement,
 * pour qu'un menu ancien reste modifiable, sauf si elles exécutent du code.
 */
export function firstRefusedMenuUrl(items: readonly LinkLike[], alreadyStored: ReadonlySet<string> = new Set()): string | null {
	for (const item of items) {
		const url = typeof item.url === 'string' ? item.url : '';
		const children = item.children ?? [];
		// Un titre de colonne n'a pas d'adresse : seul son libellé est affiché.
		const isHeading = url === '' && children.length > 0;
		const kept = alreadyStored.has(url) && !isExecutableUrl(url);
		if (!isHeading && !kept && safeLinkHref(url) === null) return url;
		const nested = firstRefusedMenuUrl(children, alreadyStored);
		if (nested !== null) return nested;
	}
	return null;
}
