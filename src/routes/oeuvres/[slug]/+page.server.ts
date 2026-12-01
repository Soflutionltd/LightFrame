/**
 * LIGHTFRAME — Fiche d'une œuvre (instance mono-site).
 *
 * Le contenu vient du gabarit `_templates/artwork` s'il existe en base
 * (donc éditable au CMS), sinon du gabarit par défaut fourni par le code.
 * Les blocs lisent l'œuvre courante via leurs `bindings` (`item.*`).
 */
import { alternatesOf, loadLinkers, localizeMenus, localizePage, localizeSite, requestLang, type Linker } from '#lib/server/content-i18n/public.js';
import { error } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { getServerD1, getServerDb } from '#lib/db/server.js';
import {
  liveSite,
  loadMediaAlt,
  loadSiteMenus,
  resolvePrimarySite,
  siteImages,
  withMediaAlt
} from '#lib/server/site-loader.js';
import { resolvePreview } from '#lib/server/preview.js';
import { handleInquiry } from '#lib/server/inquiry-action.js';
import { requireExtension } from '#lib/server/extensions.js';
import { artworkStructuredData } from '#lib/server/structured-data.js';
import { ARTWORK_TEMPLATE_SLUG, artworkDetailTemplate } from '#lib/templates/artwork-detail.js';
import { publicPageContent } from '#lib/utils/page-content.js';
import { resolveSiteSettings } from '#lib/utils/site-settings.js';
import type { Page } from '#lib/types/index.js';
import { publicText } from '#lib/content-i18n/public-text.js';
import type { PublicArtworkDetail } from '#lib/db/types.js';

function priceLabel(artwork: PublicArtworkDetail, lang: string): string {
  if (artwork.status === 'sold') return publicText(lang, 'sold');
  if (artwork.price == null) return publicText(lang, 'priceOnRequest');

  return new Intl.NumberFormat(lang, {
    style: 'currency',
    currency: artwork.currency || 'EUR',
    maximumFractionDigits: 0
  }).format(artwork.price);
}

export const load: PageServerLoad = async (event) => {
  const { params } = event;
  const site = await resolvePrimarySite();
  if (!site) throw error(404, 'Page introuvable');
  requireExtension(site, 'gallery');

  const preview = await resolvePreview(event, site.id);
  const pl = requestLang(site, event.locals);
  event.locals.siteLang = pl.lang;
  const db = getServerDb();
  const d1 = getServerD1();
  const artwork = await db.getPublishedArtworkBySlug(site.id, params.slug);
  if (!artwork) throw error(404, 'Œuvre introuvable');

  const templatePage = await db.getPageBySlug(site.id, ARTWORK_TEMPLATE_SLUG);
  const templateBlocks = !templatePage
    ? artworkDetailTemplate()
    : preview
      ? (templatePage.content?.blocks ?? [])
      : templatePage.status === 'published'
        ? publicPageContent(templatePage).blocks
        : artworkDetailTemplate();

  const metaLine = [artwork.medium, artwork.dimensions, artwork.year].filter(Boolean).join(' · ');
  const subjectLabel = artwork.artist ? `${artwork.title} — ${artwork.artist}` : artwork.title;

  // Page synthétique : le renderer public consomme le même format qu'une page réelle.
  const content = { blocks: templateBlocks };
  const page: Page = {
    id: templatePage?.id ?? 'artwork-template',
    site_id: site.id,
    title: artwork.title,
    slug: `oeuvres/${artwork.slug || artwork.id}`,
    content,
    published_content: content,
    seo: {
      title: `${artwork.title} — ${site.name}`,
      description:
        artwork.description || [subjectLabel, metaLine].filter(Boolean).join(' · '),
      image: artwork.image || site.seo_defaults?.image
    },
    is_homepage: false,
    status: 'published',
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString()
  };

  const [artworks, menus, structuredData, altLookup] = await Promise.all([
    db.getPublishedArtworks(site.id),
    loadSiteMenus(site.id, preview),
    artworkStructuredData(db, site, artwork, event.url.origin),
    loadMediaAlt(site.id)
  ]);

  const mainPath = `/oeuvres/${artwork.slug || artwork.id}`;
  const linkers = d1 && pl.languages.length > 1 ? await loadLinkers(d1, site.id, pl) : new Map<string, Linker>();
  const linker = linkers.get(pl.lang);
  let shownSite = liveSite(site, preview);
  let shownPage = withMediaAlt(page, altLookup);
  let shownMenus = menus;
  if (pl.secondary && d1 && linker) {
    [shownSite, shownPage, shownMenus] = await Promise.all([
      localizeSite(d1, shownSite, pl.lang),
      localizePage(d1, shownPage, pl.lang, linker, { blocksOnly: true }),
      localizeMenus(d1, site.id, menus, pl.lang, linker)
    ]);
  }

  const images = await siteImages(site.id, { site: shownSite, page: shownPage, artworks, artwork });
  return {
    site: shownSite,
    page: shownPage,
    pageId: page.id,
    preview,
    images,
    artworks,
    menus: shownMenus,
    structuredData,
    i18n: { lang: pl.lang, main: pl.main, prefix: pl.prefix, alternates: alternatesOf(mainPath, linkers) },
    scope: {
      item: {
        ...artwork,
        metaLine,
        priceLabel: priceLabel(artwork, pl.lang),
        subjectLabel
      }
    }
  };
};

export const actions: Actions = {
  inquiry: async ({ request, url, getClientAddress }) => {
    const site = await resolvePrimarySite();
    if (!site) throw error(404, 'Page introuvable');
    requireExtension(site, 'gallery');
    return handleInquiry({ request, url, site, clientAddress: getClientAddress() });
  }
};
