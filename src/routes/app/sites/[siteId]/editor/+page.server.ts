/**
 * LIGHTFRAME - Editor Page Server
 * Charge le site + la page à éditer depuis la source de données serveur
 * (D1). Crée une page d'accueil brouillon si absente.
 */

import { error } from '@sveltejs/kit';
import { publicText } from '#lib/content-i18n/public-text.js';
import { resolveSiteSettings } from '#lib/utils/site-settings.js';
import type { PageServerLoad } from './$types';
import { getServerD1, getServerDb, hasD1 } from '#lib/db/server.js';
import { listReusableComponents, type ReusableComponent } from '#lib/server/reusable-components.js';
import { hasPageRooms } from '#lib/server/collab/rooms.js';
import { resolvePrimarySite } from '#lib/server/site-loader.js';
import { ARTWORK_TEMPLATE_SLUG } from '#lib/templates/artwork-detail.js';
import type { DatabaseAdapter } from '#lib/db/types.js';
import type { EditorNavPage } from '#lib/utils/editor-page-switcher.js';
import type { Menu } from '#lib/types/content.js';
import { isTemplatePartArea, type Page, type PageContent, type TemplatePartArea } from '#lib/types/index.js';

function defaultPartContent(area: TemplatePartArea, lang: string): PageContent {
  if (area === 'header') {
    return {
      blocks: [
        {
          id: crypto.randomUUID(),
          component: 'Container',
          props: { maxWidth: '1280px' },
          styles: { padding: '20px 24px', margin: '0 auto' },
          children: [
            {
              id: crypto.randomUUID(),
              component: 'Grid',
              props: { columns: 2, gap: '24px', alignItems: 'center', templateColumns: 'auto 1fr' },
              styles: { width: '100%' },
              children: [
                { id: crypto.randomUUID(), component: 'SiteLogo', props: { maxHeight: '44px', align: 'left' }, styles: {} },
                { id: crypto.randomUUID(), component: 'NavMenu', props: { menuSlug: 'primary', align: 'right', mobileMenu: true }, styles: {} }
              ]
            }
          ]
        }
      ]
    };
  }
  if (area === 'footer') {
    return {
      blocks: [
        {
          id: crypto.randomUUID(),
          component: 'Container',
          props: { maxWidth: '1280px' },
          styles: { padding: '32px 24px', margin: '0 auto', textAlign: 'center' },
          children: [
            {
              id: crypto.randomUUID(),
              component: 'Text',
              props: { content: `© ${new Date().getFullYear()} ${publicText(lang, 'rights')}.` },
              styles: { fontSize: '12px' }
            }
          ]
        }
      ]
    };
  }
  return {
    blocks: [
      { id: crypto.randomUUID(), component: 'SideRail', props: { text: '@account', href: '', side: 'left', offset: '24px' }, styles: {} }
    ]
  };
}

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
  const rawPart = url.searchParams.get('part');
  const partArea: TemplatePartArea | null = isTemplatePartArea(rawPart) ? rawPart : null;
  const writable = hasD1();
  // Sans D1 (vite dev seul) : l'éditeur retombe sur sa page de démonstration.
  if (!writable) {
    return {
      siteId,
      site: null,
      page: null,
      partArea: null,
      writable,
      framePath: null,
      parent: null,
      collab: false,
      sitePages: [] as EditorNavPage[],
      siteMenus: [] as Array<Pick<Menu, 'slug' | 'items'>>,
      reusableComponents: [] as ReusableComponent[]
    };
  }
  const db = getServerDb();

  let site = null;
  let page: Page | null = null;

  try {
    site = await db.getSite(siteId);
    if (partArea) {
      const existingPart = await db.getTemplatePart(siteId, partArea);
      const now = new Date().toISOString();
      const siteLang = resolveSiteSettings(site?.settings).language;
      page = {
        id: existingPart?.id ?? `part-${partArea}`,
        site_id: siteId,
        title: existingPart?.title || '',
        slug: `_part_${partArea}`,
        content: existingPart?.content ?? defaultPartContent(partArea, siteLang),
        published_content: existingPart?.published_content ?? null,
        seo: {},
        is_homepage: false,
        status: existingPart?.status ?? 'draft',
        created_at: existingPart?.created_at ?? now,
        updated_at: existingPart?.updated_at ?? now
      };
    } else {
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
    }
  } catch {
    // Lecture en échec → l'éditeur retombe sur la démo
  }

  if (page && page.site_id !== siteId) throw error(404, 'Page introuvable');

  const d1 = getServerD1();
  const [framePath, rawPages, rawMenus, reusableComponents] = await Promise.all([
    partArea ? Promise.resolve(null) : framePathFor(db, page, siteId),
    db.getPageSummaries(siteId).catch(() => []),
    db.getMenus(siteId).catch(() => []),
    d1 ? listReusableComponents(d1, siteId).catch(() => []) : Promise.resolve([])
  ]);
  const sitePages: EditorNavPage[] = rawPages.map((item) => ({
    id: item.id,
    title: item.title,
    slug: item.slug,
    isHomepage: item.is_homepage,
    status: item.status
  }));
  const siteMenus: Array<Pick<Menu, 'slug' | 'items'>> = rawMenus.map((menu) => ({
    slug: menu.slug,
    items: menu.items
  }));
  // Sous-page : le début de son lien vient de sa page parente, affichée dans les réglages.
  const parentPage = !partArea && page?.parent_id ? await db.getPage(page.parent_id).catch(() => null) : null;
  const parent = parentPage ? { title: parentPage.title, slug: parentPage.slug } : null;
  // Avec une salle, la page s'édite à plusieurs en direct ; sinon enregistrement automatique classique.
  return {
    siteId,
    site,
    page,
    partArea,
    writable,
    framePath,
    parent,
    collab: !partArea && writable && hasPageRooms(),
    sitePages,
    siteMenus,
    reusableComponents
  };
};
