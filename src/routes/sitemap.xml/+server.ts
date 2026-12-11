/**
 * LIGHTFRAME — GET /sitemap.xml
 * Site servi à la racine : pages publiées (hors noindex et gabarits), fiches d'œuvres et articles ;
 * vide quand le site entier est masqué aux moteurs (Réglages).
 * Instance produit : pages de la vitrine.
 */

import type { RequestHandler } from './$types';
import { getServerD1, getServerDb } from '#lib/db/server.js';
import { resolvePrimarySite } from '#lib/server/site-loader.js';
import { buildSitemapXml, siteSitemapEntries, type SitemapEntry } from '#lib/server/seo.js';
import { sitePublishedArtworks } from '#lib/server/extensions.js';
import { extensionSitemapEntries } from '#lib/extensions/server.js';
import { publishedPostEntries } from '#lib/server/blog.js';
import { loadLinkers } from '#lib/server/content-i18n/public.js';
import { resolveSiteSettings, siteLanguages } from '#lib/utils/site-settings.js';

const PRODUCT_PATHS: SitemapEntry[] = [{ path: '/' }, { path: '/download' }];

export const GET: RequestHandler = async ({ url }) => {
	const site = await resolvePrimarySite();
	let entries = PRODUCT_PATHS;
	if (site?.seo_defaults?.noindex) {
		entries = [];
	} else if (site) {
		const db = getServerDb();
		const d1 = getServerD1();
		const [pages, artworks, posts] = await Promise.all([
			db.getPageSummaries(site.id),
			sitePublishedArtworks(db, site),
			d1 ? publishedPostEntries(d1, site.id) : Promise.resolve([])
		]);
		const main = siteSitemapEntries(pages, extensionSitemapEntries(site.extensions, artworks), posts);
		const settings = resolveSiteSettings(site.settings);
		if (d1 && settings.languages.length > 0) {
			// Chaque adresse existe dans chaque langue : une entrée par langue, liées entre elles.
			const linkers = await loadLinkers(d1, site.id, { main: settings.language, languages: siteLanguages(settings) });
			entries = main.flatMap((entry) => {
				const alternates = [...linkers.values()].map((linker) => ({ lang: linker.lang, path: linker.href(entry.path) }));
				return alternates.map((alternate) => ({ ...entry, path: alternate.path, alternates }));
			});
		} else {
			entries = main;
		}
	}

	return new Response(buildSitemapXml(url.origin, entries), {
		headers: {
			'Content-Type': 'application/xml; charset=utf-8',
			'Cache-Control': 'public, max-age=3600'
		}
	});
};
