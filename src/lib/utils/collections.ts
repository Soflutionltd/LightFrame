/**
 * LIGHTFRAME — Helpers purs pour les collections (niveau 1 : données sur-mesure sans redéploiement).
 */
import type { Block } from '#lib/types/widget.js';
import type { CollectionField } from '#lib/types/content.js';

export interface PublicCollectionData {
	slug: string;
	name: string;
	fields: CollectionField[];
	items: Array<Record<string, unknown>>;
}

export interface SidebarCollection {
	id: string;
	name: string;
	slug: string;
}

const SLUG_RE = /^[a-z0-9](?:[a-z0-9-]{0,62}[a-z0-9])?$/;

export function normalizeCollectionSlug(value: unknown): string {
	if (typeof value !== 'string') return '';
	const slug = value.trim().toLowerCase();
	return SLUG_RE.test(slug) ? slug : '';
}

/** Collecte tous les slugs de collections référencés par des blocs `CollectionGrid` d'une page. */
export function collectCollectionSlugs(blocks: readonly Block[]): string[] {
	const slugs = new Set<string>();
	const visit = (list: readonly Block[]) => {
		for (const block of list) {
			const kind = block.component.toLowerCase();
			if (kind === 'collectiongrid' || kind === 'collectionloop') {
				const slug = normalizeCollectionSlug(block.props?.collectionSlug);
				if (slug) slugs.add(slug);
			}
			if (Array.isArray(block.children) && block.children.length > 0) {
				visit(block.children);
			}
		}
	};
	visit(blocks);
	return [...slugs];
}

/** Résout les éléments à afficher dans `CollectionGrid` (base D1 si connecté, sinon `items` manuels). */
export function resolveCollectionItems(
	collectionData: PublicCollectionData | null | undefined,
	fallbackItems: unknown,
	limit = 0
): Array<Record<string, unknown>> {
	let list: Array<Record<string, unknown>> = [];
	if (collectionData) {
		list = collectionData.items;
	} else if (Array.isArray(fallbackItems)) {
		list = fallbackItems.filter(
			(item): item is Record<string, unknown> => typeof item === 'object' && item !== null && !Array.isArray(item)
		);
	} else if (typeof fallbackItems === 'string') {
		try {
			const parsed = JSON.parse(fallbackItems) as unknown;
			if (Array.isArray(parsed)) {
				list = parsed.filter(
					(item): item is Record<string, unknown> => typeof item === 'object' && item !== null && !Array.isArray(item)
				);
			}
		} catch {
			list = [];
		}
	}
	return limit > 0 ? list.slice(0, limit) : list;
}
