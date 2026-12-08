/**
 * LIGHTFRAME - Editor Page Server
 * Charge le site + la page à éditer depuis la source de données serveur
 * (D1). Crée une page d'accueil brouillon si absente.
 */

import { error } from '@sveltejs/kit';
import { publicText } from '#lib/content-i18n/public-text.js';
import { resolveSiteSettings } from '#lib/utils/site-settings.js';
import type { PageServerLoad } from './$types';
import { getServerDb, hasD1 } from '#lib/db/server.js';
import { hasPageRooms } from '#lib/server/collab/rooms.js';
import { resolvePrimarySite } from '#lib/server/site-loader.js';
import { ARTWORK_TEMPLATE_SLUG } from '#lib/templates/artwork-detail.js';
import type { DatabaseAdapter } from '#lib/db/types.js';
import type { Page } from '#lib/types/index.js';

/**
 * Chemin public où l'aperçu en cadre affiche la page, ou null (éditeur classique) :
 * seulement pour le site servi à la racine de cette instance.
 */
async function framePathFor(
  db: DatabaseAdapter,
  page: Page | null,
  siteId: string,
): Promise<string | null> {
  if (!page || !hasD1()) return null;
  const primary = await resolvePrimarySite();
  if (primary?.id !== siteId) return null;

  if (page.is_homepage) return '/';
  if (page.slug === ARTWORK_TEMPLATE_SLUG) {
    const [first] = await db.getPublishedArtworks(siteId);
    const key = first?.slug || first?.id;
    return key ? `/oeuvres/${encodeURIComponent(key)}` : null;
  }
  if (page.slug.startsWith('_')) return null;
  const path = page.slug.replace(/^\/+/, '');
  return path ? `/${path.split('/').map(encodeURIComponent).join('/')}` : '/';
}

export const load: PageServerLoad = async ({ params, url }) => {
  const { siteId } = params;
  const pageId = url.searchParams.get('page');
  const writable = hasD1();
  // Sans D1 (vite dev seul) : l'éditeur retombe sur sa page de démonstration.
  if (!writable) return { siteId, site: null, page: null, writable, framePath: null, collab: false };
  const db = getServerDb();

  let site = null;
  let page = null;

  try {
    site = await db.getSite(siteId);
    page = pageId ? await db.getPage(pageId) : await db.getHomepage(siteId);

    // Pas encore de page d'accueil → on en crée une (brouillon) si le backend est inscriptible
    if (!page && writable && site) {
      page = await db.createPage({
        site_id: siteId,
        title: publicText(resolveSiteSettings(site.settings).language, 'home'),
        slug: '',
        content: { blocks: [] },
        is_homepage: true,
        status: 'draft'
      });
    }
  } catch {
    // Lecture en échec → l'éditeur retombe sur la démo
  }

  if (page && page.site_id !== siteId) throw error(404, 'Page introuvable');

  const framePath = await framePathFor(db, page, siteId);
  // Sous-page : le début de son lien vient de sa page parente, affichée dans les réglages.
  const parentPage = page?.parent_id ? await db.getPage(page.parent_id).catch(() => null) : null;
  const parent = parentPage ? { title: parentPage.title, slug: parentPage.slug } : null;
  // Avec une salle, la page s'édite à plusieurs en direct ; sinon enregistrement automatique classique.
  return {
    siteId,
    site,
    page,
    writable,
    framePath,
    parent,
    collab: writable && hasPageRooms()
  };
};
