/**
 * LIGHTFRAME — Dimensions et tailles réduites des images d'une page publique.
 *
 * Le chargement d'une page lit ici, dans la médiathèque, ce que ses blocs doivent savoir de
 * chaque image citée pour écrire `srcset`, `sizes`, `width` et `height`.
 */
import type { D1Like } from '#lib/db/d1-adapter.js';
import {
	collectImageUrls,
	imageLookup,
	manifestFor,
	parseImageMeta,
	pathOf,
	type ImageManifest,
	type ImageMeta
} from '#lib/utils/responsive-image.js';

/** D1 accepte 100 paramètres par requête : 90 adresses, plus l'identifiant du site. */
const IMAGE_QUERY_SIZE = 90;

/**
 * Dimensions et tailles réduites des images de la médiathèque, parmi celles que citent `data`.
 * Vide tant qu'aucune image du site n'a été mesurée.
 */
export async function readSiteImages(d1: D1Like, siteId: string, data: unknown): Promise<ImageManifest> {
	// Seules les images citées sont lues : la médiathèque entière peut compter des milliers de lignes.
	const cited = new Set<string>();
	for (const url of collectImageUrls(data)) cited.add(url).add(pathOf(url));
	const urls = [...cited];
	const known: Array<{ url: string; meta: ImageMeta }> = [];
	for (let start = 0; start < urls.length; start += IMAGE_QUERY_SIZE) {
		const chunk = urls.slice(start, start + IMAGE_QUERY_SIZE);
		const { results } = await d1
			.prepare(
				`SELECT url, dimensions, variants FROM media
				 WHERE site_id = ? AND dimensions IS NOT NULL AND url IN (${chunk.map(() => '?').join(', ')})`
			)
			.bind(siteId, ...chunk)
			.all<{ url: string; dimensions: string | null; variants: string | null }>();
		for (const row of results ?? []) {
			const meta = parseImageMeta(row.dimensions, row.variants);
			if (meta) known.push({ url: row.url, meta });
		}
	}
	return known.length ? manifestFor(data, imageLookup(known)) : {};
}
