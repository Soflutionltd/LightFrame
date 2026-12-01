/**
 * LIGHTFRAME — Boutique : contexte des pages publiques (site, base, réglages) et page synthétique.
 */
import { error } from '@sveltejs/kit';
import { getServerD1 } from '#lib/db/server.js';
import { hasExtension } from '#lib/extensions/index.js';
import type { RequestEvent } from '@sveltejs/kit';
import { loadSiteAndPage, resolvePrimarySite } from '#lib/server/site-loader.js';
import { resolvePreview } from '#lib/server/preview.js';
import type { Page, Site } from '#lib/types/index.js';
import { getShopSettings } from './store.js';

/** Site servi, sa base et ses réglages de boutique ; 404 si la boutique n'est pas activée. */
export async function shopContext() {
	const context = await shopContextOrNull();
	if (!context) throw error(404, 'Page introuvable');
	return context;
}

/** Comme `shopContext`, mais null quand la boutique n'est pas activée (la page du CMS reprend l'adresse). */
export async function shopContextOrNull() {
	const site = await resolvePrimarySite();
	const db = getServerD1();
	if (!site || !db || !hasExtension(site.extensions ?? [], 'shop')) return null;
	return { site, db, settings: await getShopSettings(db, site.id) };
}

/**
 * Boutique désactivée : l'adresse (/shop, /cart, /order/…) reste celle d'une éventuelle page du
 * site de même chemin, servie comme par la route générale.
 */
export async function pageInstead(event: RequestEvent, pathKey: string) {
	const site = await resolvePrimarySite();
	if (!site) throw error(404, 'Page introuvable');
	const preview = await resolvePreview(event, site.id);
	return { ...(await loadSiteAndPage(event.locals, site, pathKey, event.url.origin, preview)), fallback: true as const };
}

/** Page sans blocs : le contenu de la boutique s'affiche à la suite, dans le gabarit du site. */
export function shopPage(site: Pick<Site, 'id' | 'name'>, id: string, title: string, slug: string, noindex = false): Page {
	const now = new Date().toISOString();
	return {
		id,
		site_id: site.id,
		title,
		slug,
		content: { blocks: [] },
		published_content: { blocks: [] },
		seo: { title: `${title} | ${site.name}`, ...(noindex ? { noindex: true } : {}) },
		is_homepage: false,
		status: 'published',
		created_at: now,
		updated_at: now
	};
}
