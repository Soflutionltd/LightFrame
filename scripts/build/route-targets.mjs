/**
 * LIGHTFRAME — Partage des routes entre les deux sorties du build.
 *
 * Sur Cloudflare, un site tourne sur plusieurs Workers : l'application complète (`<slug>`), et un
 * Worker léger qui ne sert que les pages publiques aux visiteurs anonymes (`<slug>-pages`). Un Worker
 * démarre d'autant plus vite qu'il est petit : sans l'administration ni l'authentification, il pèse
 * ~1,4 Mio au lieu de ~9 Mio, et un premier visiteur attend ~120 ms au lieu de ~280 ms (banc de
 * vitesse, 03/12/2026).
 *
 * Chaque entrée de `src/routes` est classée ici, une seule fois :
 *  - PAGES_ROUTES : présentes dans les deux sorties ;
 *  - APP_ROUTES : seulement dans l'application complète (administration, connexion, API, MCP,
 *    panier et commande, qui posent des cookies ou attendent des formulaires).
 * Un test refuse toute entrée non classée : une nouvelle route doit choisir son camp.
 * Les adresses des routes de l'application sont listées dans src/lib/utils/app-paths.ts (aiguillage,
 * liens ouverts par un chargement complet), tenu à jour par le même test.
 *
 * L'application complète reste l'unique sortie de l'auto-hébergement ; ce partage ne la change pas.
 */
import { cpSync, existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

/** @type {readonly string[]} */
export const PAGES_ROUTES = [
  '+layout.server.ts',
  '+layout.svelte',
  '+page.server.ts',
  '+page.svelte',
  '[...path]',
  '[key=indexnowkey].txt',
  'blog',
  'feed',
  'lf-product',
  'oeuvres',
  'r2',
  'robots.txt',
  'search',
  'shop',
  'sitemap.xml'
];

/** @type {readonly string[]} */
export const APP_ROUTES = [
  '(auth)',
  '.well-known',
  'api',
  'app',
  'cart',
  'download',
  'lf-design',
  'lf-preview',
  'lf-speed',
  'mcp',
  'oauth',
  'order',
  'setup',
  'sites',
  'updates'
];

/**
 * Routes internes d'une route de l'application, recopiées aussi dans la sortie « pages » parce
 * qu'une page publique en a besoin côté serveur : le hook `reroute` (src/hooks.ts) lit le mode de
 * l'instance par `/api/internal/instance-mode`, par une requête interne au même Worker.
 * @type {readonly string[]}
 */
export const SHARED_APP_ROUTES = ['api/internal/instance-mode'];

/** Dossier des routes de la sortie « pages », recopié à chaque build (hors dépôt). */
export const PAGES_ROUTES_DIR = '.lf-pages/routes';

/**
 * Entrées de `src/routes` sans camp, rangées dans les deux camps, ou classées mais absentes.
 * @param {string[]} entries
 */
export function classifyRoutes(entries) {
  const pages = new Set(PAGES_ROUTES);
  const app = new Set(APP_ROUTES);
  return {
    unclassified: entries.filter((entry) => !pages.has(entry) && !app.has(entry)),
    inBoth: PAGES_ROUTES.filter((entry) => app.has(entry)),
    missing: [...PAGES_ROUTES, ...APP_ROUTES].filter((entry) => !entries.includes(entry))
  };
}

/**
 * Recopie les routes publiques de `<rootDir>/src/routes` dans `<rootDir>/.lf-pages/routes` et
 * renvoie ce dossier. Refuse de construire si le classement n'est plus à jour.
 * @param {string} rootDir
 * @returns {string}
 */
export function preparePagesRoutes(rootDir) {
  const source = join(rootDir, 'src/routes');
  // Fichier du Finder de macOS, jamais versionné : ni route ni oubli.
  const entries = readdirSync(source).filter((entry) => entry !== '.DS_Store');
  const { unclassified, inBoth, missing } = classifyRoutes(entries);
  const problems = [
    ...unclassified.map((entry) => `route non classée : ${entry}`),
    ...inBoth.map((entry) => `route classée deux fois : ${entry}`),
    ...missing.map((entry) => `route classée mais absente : ${entry}`)
  ];
  if (problems.length > 0) {
    throw new Error(`scripts/build/route-targets.mjs à mettre à jour :\n  ${problems.join('\n  ')}`);
  }
  const target = join(rootDir, PAGES_ROUTES_DIR);
  rmSync(target, { recursive: true, force: true });
  mkdirSync(target, { recursive: true });
  for (const entry of PAGES_ROUTES) {
    const from = join(source, entry);
    if (!existsSync(from)) throw new Error(`Route publique introuvable : ${from}`);
    cpSync(from, join(target, entry), { recursive: true });
  }
  for (const route of SHARED_APP_ROUTES) {
    const from = join(source, route);
    if (!APP_ROUTES.includes(route.split('/')[0]) || !existsSync(from)) {
      throw new Error(`Route partagée invalide : ${route} (doit exister sous une route de l'application)`);
    }
    cpSync(from, join(target, route), { recursive: true });
  }
  // `src/routes/+layout.svelte` importe `../app.css` : la copie le retrouve à la même place.
  writeFileSync(join(target, '..', 'app.css'), "/* Recopié par scripts/build/route-targets.mjs */\n@import '../src/app.css';\n");
  return target;
}
