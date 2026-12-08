/**
 * LIGHTFRAME — Sites découpés de la flotte : trois Workers au lieu d'un.
 *
 *   <slug>-web    aiguillage (src/gateway), porte le domaine et l'adresse workers.dev publique ;
 *   <slug>-pages  pages publiques (sortie « pages », npm run build:split), sans adresse à lui ;
 *   <slug>        application complète, inchangée (sa config reste instances/<slug>/wrangler.toml).
 *
 * Un site est découpé quand son entrée de instances/fleet.json porte `"split": true`. Les configs
 * des deux nouveaux Workers ne sont pas écrites à la main : elles sont tirées de celle de
 * l'application à chaque déploiement, pour ne jamais diverger d'elle (même base, mêmes médias,
 * mêmes variables). Elles sont écrites dans .lf-split/<slug>/, hors du dépôt.
 *
 * Le Worker des pages ne reçoit ni secret, ni Durable Object, ni navigateur, ni IA, ni cron, ni
 * service de mise à jour : un visiteur anonyme n'en a pas besoin, et l'aiguillage envoie tout le
 * reste à l'application. Une clé inconnue dans la config d'un site arrête tout : il faut décider
 * si les pages en ont besoin avant de déployer.
 *
 * Ne concerne que la flotte hébergée sur Cloudflare : une instance auto-hébergée garde
 * l'application seule.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parse } from 'smol-toml';
import { APP_OUTPUT, PAGES_OUTPUT } from '../build/merge-app-assets.mjs';

export const SPLIT_DIR = '.lf-split';
export const GATEWAY_ENTRY = 'src/gateway/worker.ts';

/**
 * Clés de la config d'un site reprises telles quelles par le Worker des pages. `observability` :
 * les journaux suivent les pages publiques comme l'application, pour mesurer chaque page.
 */
const SHARED_KEYS = ['compatibility_date', 'compatibility_flags', 'r2_buckets', 'vars', 'observability'];
/** Clés propres à l'application (ou réécrites pour les pages, comme d1_databases). */
const APP_ONLY_KEYS = ['name', 'main', 'assets', 'secrets', 'd1_databases', 'durable_objects', 'migrations', 'browser', 'ai', 'services', 'triggers'];

/** @param {string} slug */
export const pagesWorkerName = (slug) => `${slug}-pages`;
/** @param {string} slug */
export const gatewayWorkerName = (slug) => `${slug}-web`;

/**
 * @typedef {Record<string, unknown> & { name?: string, compatibility_date?: string, d1_databases?: Array<Record<string, unknown>>, r2_buckets?: Array<Record<string, unknown>> }} WranglerConfig
 */

/**
 * @param {WranglerConfig} app config de l'application du site
 * @param {string} slug
 */
function assertSplittable(app, slug) {
	if (app.name !== slug) throw new Error(`Config de ${slug} : name = « ${app.name} », attendu « ${slug} »`);
	const unknown = Object.keys(app).filter((key) => !SHARED_KEYS.includes(key) && !APP_ONLY_KEYS.includes(key));
	if (unknown.length > 0) {
		throw new Error(`Config de ${slug} : clé(s) inconnue(s) du découpage (${unknown.join(', ')}). Décider dans scripts/fleet/split.mjs si les pages en ont besoin.`);
	}
	if (!app.d1_databases?.some((db) => db.binding === 'AUTH_DB')) throw new Error(`Config de ${slug} : base AUTH_DB absente`);
	if (!app.r2_buckets?.some((bucket) => bucket.binding === 'MEDIA_BUCKET')) throw new Error(`Config de ${slug} : bucket MEDIA_BUCKET absent`);
}

/**
 * Worker des pages publiques : même base et mêmes médias que l'application, sans adresse
 * workers.dev (on n'y entre que par l'aiguillage).
 * @param {WranglerConfig} app
 * @param {{ slug: string, rootDir: string }} options
 */
export function pagesWorkerConfig(app, { slug, rootDir }) {
	assertSplittable(app, slug);
	/** @type {Record<string, unknown>} */
	const config = {
		name: pagesWorkerName(slug),
		main: join(rootDir, PAGES_OUTPUT, '_worker.js'),
		assets: { directory: join(rootDir, PAGES_OUTPUT), binding: 'ASSETS' },
		workers_dev: false,
		preview_urls: false,
		// Les migrations passent par l'application : le Worker des pages ne fait que lire le schéma.
		d1_databases: (app.d1_databases ?? []).map(({ migrations_dir: _migrations, ...db }) => db)
	};
	for (const key of SHARED_KEYS) if (app[key] !== undefined) config[key] = app[key];
	return config;
}

/**
 * Aiguillage : quelques Ko, relié aux pages et à l'application par des liaisons de service.
 * Reçoit la liaison D1 `AUTH_DB` (lecture du cache HTML `page_cache`) et la version du build
 * (`LF_BUILD_ID`) pour servir les pages déjà prêtes sans réveiller le Worker SvelteKit.
 * @param {WranglerConfig} app
 * @param {{ slug: string, rootDir: string, version?: string }} options
 */
export function gatewayWorkerConfig(app, { slug, rootDir, version }) {
	assertSplittable(app, slug);
	const appVars = /** @type {Record<string, unknown> | undefined} */ (app.vars);
	const zoneId = typeof appVars?.CF_ZONE_ID === 'string' && appVars.CF_ZONE_ID.trim() ? appVars.CF_ZONE_ID.trim() : null;
	/** @type {Record<string, string>} */
	const vars = {};
	if (version) vars.LF_BUILD_ID = version;
	if (zoneId) vars.CF_ZONE_ID = zoneId;
	/** @type {Record<string, unknown>} */
	const config = {
		name: gatewayWorkerName(slug),
		main: join(rootDir, GATEWAY_ENTRY),
		compatibility_date: app.compatibility_date,
		workers_dev: true,
		preview_urls: false,
		d1_databases: (app.d1_databases ?? []).map(({ migrations_dir: _migrations, ...db }) => db),
		services: [
			{ binding: 'PAGES', service: pagesWorkerName(slug) },
			{ binding: 'APP', service: slug }
		]
	};
	if (Object.keys(vars).length > 0) config.vars = vars;
	return config;
}

/**
 * Écrit les configs des Workers pages et aiguillage d'un site, et vérifie que les deux sorties du
 * build sont là. Renvoie leurs chemins.
 * @param {{ slug: string, config: string, rootDir: string }} site `config` : chemin de la config de l'application, relatif à `rootDir`
 * @returns {{ pages: string, gateway: string }}
 */
export function writeSplitConfigs({ slug, config, rootDir }) {
	/** @type {WranglerConfig} */
	const app = parse(readFileSync(join(rootDir, config), 'utf8'));
	const version = builtVersion(rootDir);
	const dir = join(rootDir, SPLIT_DIR, slug);
	mkdirSync(dir, { recursive: true });
	const pages = join(dir, 'pages.json');
	const gateway = join(dir, 'web.json');
	writeFileSync(pages, `${JSON.stringify(pagesWorkerConfig(app, { slug, rootDir }), null, 2)}\n`);
	writeFileSync(gateway, `${JSON.stringify(gatewayWorkerConfig(app, { slug, rootDir, version }), null, 2)}\n`);
	return { pages, gateway };
}

/**
 * Nom de version commun aux deux sorties du build présent (`/_app/version.json`).
 * @param {string} rootDir
 */
export function builtVersion(rootDir) {
	/** @type {(dir: string) => string} */
	const read = (dir) => JSON.parse(readFileSync(join(rootDir, dir, '_app', 'version.json'), 'utf8')).version;
	const app = read(APP_OUTPUT);
	const pages = read(PAGES_OUTPUT);
	if (app !== pages) throw new Error(`Build incohérent : application ${app}, pages ${pages} (npm run build:split)`);
	return app;
}
