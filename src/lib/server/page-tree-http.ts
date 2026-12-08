/**
 * LIGHTFRAME — Arborescence des pages : réponses HTTP des refus.
 */
import { error } from '@sveltejs/kit';
import { m } from '#lib/paraglide/messages.js';
import { MAX_PAGE_DEPTH, PageTreeError } from '#lib/utils/page-tree.js';

/** Message lisible d'un refus de rangement (aussi rendu par les outils de l'assistant). */
export function pageTreeMessage(err: PageTreeError): string {
	switch (err.reason) {
		case 'parent_missing':
			return m.pages_tree_missing();
		case 'parent_self':
		case 'parent_cycle':
			return m.pages_tree_cycle();
		case 'parent_homepage':
		case 'homepage_child':
			return m.pages_tree_homepage();
		case 'depth':
			return m.pages_tree_depth({ max: MAX_PAGE_DEPTH });
		case 'slug_taken':
			return m.pages_tree_slug_taken({ slug: err.slug ?? '' });
	}
}

/** Transforme un refus de rangement en réponse 4xx ; toute autre erreur repart telle quelle. */
export function throwPageTreeRefusal(err: unknown): never {
	if (!(err instanceof PageTreeError)) throw err;
	throw error(err.reason === 'slug_taken' ? 409 : 400, pageTreeMessage(err));
}
