/**
 * LIGHTFRAME — Chargement serveur des collections pour les pages publiques (SSR sans JS client).
 */
import type { DatabaseAdapter } from '#lib/db/types.js';
import type { Block } from '#lib/types/widget.js';
import { collectCollectionSlugs, type PublicCollectionData } from '#lib/utils/collections.js';

/**
 * Charge uniquement les collections référencées par les blocs `CollectionGrid` de la page.
 * Zéro requête SQL si aucun bloc de la page ne référence de `collectionSlug`.
 */
export async function loadPageCollections(
	db: DatabaseAdapter,
	siteId: string,
	blocks: readonly Block[],
	preview: boolean
): Promise<Record<string, PublicCollectionData>> {
	const slugs = collectCollectionSlugs(blocks);
	if (slugs.length === 0) return {};

	const entries = await Promise.all(
		slugs.map(async (slug): Promise<[string, PublicCollectionData] | null> => {
			const collection = await db.getCollectionBySlug(siteId, slug);
			if (!collection) return null;
			const allItems = await db.getCollectionItems(collection.id);
			const visible = preview ? allItems : allItems.filter((item) => item.status === 'published');
			return [
				collection.slug,
				{
					slug: collection.slug,
					name: collection.name,
					fields: collection.fields,
					items: visible.map((item) => item.data)
				}
			];
		})
	);

	const out: Record<string, PublicCollectionData> = {};
	for (const entry of entries) {
		if (entry) out[entry[0]] = entry[1];
	}
	return out;
}
