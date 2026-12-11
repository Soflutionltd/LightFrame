/**
 * LIGHTFRAME — Une page de site peut-elle être servie sans hydratation ?
 * Oui pour un visiteur (ni aperçu, ni membre du site, qui garde le bouton d'édition en place)
 * quand tous ses blocs s'en passent.
 */
import type { SitePageData } from '#lib/server/site-loader.js';
import { publicPageContent } from '#lib/utils/page-content.js';
import { blocksAreStaticSafe } from '#lib/utils/static-render.js';

export function canServeStatic(
	data: Pick<SitePageData, 'preview' | 'editable' | 'page'> & Partial<Pick<SitePageData, 'templateParts'>>
): boolean {
	if (data.preview || data.editable) return false;
	const parts = data.templateParts;
	const partBlocks = [
		...(parts?.header ?? []),
		...(parts?.footer ?? []),
		...(parts?.overlay ?? [])
	];
	return blocksAreStaticSafe(publicPageContent(data.page).blocks) && blocksAreStaticSafe(partBlocks);
}
