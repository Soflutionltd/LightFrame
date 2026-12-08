import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parse } from 'smol-toml';
import { afterEach, describe, expect, it } from 'vitest';
import { mergeAppAssets } from '../build/merge-app-assets.mjs';
import { builtVersion, gatewayWorkerConfig, pagesWorkerConfig, writeSplitConfigs } from './split.mjs';

const ROOT = '/projet';
const SITE_TOML = `
name = "exemple"
main = "../../.svelte-kit/cloudflare/_worker.js"
compatibility_date = "2025-01-01"
compatibility_flags = ["nodejs_compat"]

[assets]
directory = "../../.svelte-kit/cloudflare"
binding = "ASSETS"

[secrets]
required = ["BETTER_AUTH_SECRET"]

[[d1_databases]]
binding = "AUTH_DB"
database_name = "exemple-db"
database_id = "00000000-0000-0000-0000-000000000000"
migrations_dir = "../../migrations"

[[r2_buckets]]
binding = "MEDIA_BUCKET"
bucket_name = "exemple-media"

[[durable_objects.bindings]]
name = "PAGE_ROOMS"
class_name = "PageRoom"

[[migrations]]
tag = "v1-page-rooms"
new_sqlite_classes = ["PageRoom"]

[browser]
binding = "BROWSER"

[ai]
binding = "AI"

[[services]]
binding = "UPDATER"
service = "lightframe-updater"

[triggers]
crons = ["*/5 * * * *"]

[vars]
MEDIA_PUBLIC_URL = "/r2"
INSTANCE_SLUG = "exemple"
`;

const site = () => /** @type {Record<string, unknown>} */ (parse(SITE_TOML));

describe('découpage d’un site en trois Workers', () => {
	it('donne aux pages la base, les médias et les variables, sans rien de privé', () => {
		const pages = pagesWorkerConfig(site(), { slug: 'exemple', rootDir: ROOT });
		expect(pages).toEqual({
			name: 'exemple-pages',
			main: '/projet/.svelte-kit-pages/cloudflare/_worker.js',
			assets: { directory: '/projet/.svelte-kit-pages/cloudflare', binding: 'ASSETS' },
			workers_dev: false,
			preview_urls: false,
			compatibility_date: '2025-01-01',
			compatibility_flags: ['nodejs_compat'],
			d1_databases: [{ binding: 'AUTH_DB', database_name: 'exemple-db', database_id: '00000000-0000-0000-0000-000000000000' }],
			r2_buckets: [{ binding: 'MEDIA_BUCKET', bucket_name: 'exemple-media' }],
			vars: { MEDIA_PUBLIC_URL: '/r2', INSTANCE_SLUG: 'exemple' }
		});
	});

	it('relie l’aiguillage aux pages, à l’application et au cache D1', () => {
		expect(gatewayWorkerConfig(site(), { slug: 'exemple', rootDir: ROOT, version: 'v1.9.0-abc' })).toEqual({
			name: 'exemple-web',
			main: '/projet/src/gateway/worker.ts',
			compatibility_date: '2025-01-01',
			workers_dev: true,
			preview_urls: false,
			d1_databases: [{ binding: 'AUTH_DB', database_name: 'exemple-db', database_id: '00000000-0000-0000-0000-000000000000' }],
			services: [
				{ binding: 'PAGES', service: 'exemple-pages' },
				{ binding: 'APP', service: 'exemple' }
			],
			vars: { LF_BUILD_ID: 'v1.9.0-abc' }
		});
	});

	it('refuse une config dont une clé n’a pas été classée', () => {
		expect(() => pagesWorkerConfig({ ...site(), kv_namespaces: [] }, { slug: 'exemple', rootDir: ROOT })).toThrow(/kv_namespaces/);
	});

	it('refuse une config d’un autre site ou sans base ni médias', () => {
		expect(() => pagesWorkerConfig(site(), { slug: 'autre', rootDir: ROOT })).toThrow(/attendu « autre »/);
		expect(() => gatewayWorkerConfig({ ...site(), d1_databases: [] }, { slug: 'exemple', rootDir: ROOT })).toThrow(/AUTH_DB/);
		expect(() => pagesWorkerConfig({ ...site(), r2_buckets: undefined }, { slug: 'exemple', rootDir: ROOT })).toThrow(/MEDIA_BUCKET/);
	});

	it('sait découper chaque site de la flotte', () => {
		const fleet = JSON.parse(readFileSync(new URL('../../instances/fleet.json', import.meta.url), 'utf8'));
		for (const entry of fleet.sites) {
			const config = parse(readFileSync(new URL(`../../${entry.config}`, import.meta.url), 'utf8'));
			expect(() => pagesWorkerConfig(config, { slug: entry.slug, rootDir: ROOT }), entry.slug).not.toThrow();
		}
	});
});

describe('build d’un site découpé', () => {
	/** @type {string[]} */
	const dirs = [];
	afterEach(() => {
		for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
	});

	/** Faux projet avec les deux sorties ; `files` : chemins relatifs à chaque sortie. */
	function project(/** @type {{ app: Record<string, string>, pages: Record<string, string> }} */ files) {
		const root = mkdtempSync(join(tmpdir(), 'lf-split-'));
		dirs.push(root);
		for (const [output, entries] of [['.svelte-kit/cloudflare', files.app], ['.svelte-kit-pages/cloudflare', files.pages]]) {
			for (const [path, content] of Object.entries(/** @type {Record<string, string>} */ (entries))) {
				const target = join(root, /** @type {string} */ (output), path);
				mkdirSync(join(target, '..'), { recursive: true });
				writeFileSync(target, content);
			}
		}
		return root;
	}

	const VERSION = { '_app/version.json': '{"version":"v1.9.0-abc1234"}' };

	it('verse les fichiers de l’application dans les pages', () => {
		const root = project({
			app: { ...VERSION, '_app/immutable/entry/app.js': 'admin', '_app/immutable/chunks/commun.js': 'commun' },
			pages: { ...VERSION, '_app/immutable/chunks/commun.js': 'commun', '_app/immutable/entry/pages.js': 'pages' }
		});
		expect(mergeAppAssets(root)).toEqual({ copied: 1, shared: 1 });
		expect(readFileSync(join(root, '.svelte-kit-pages/cloudflare/_app/immutable/entry/app.js'), 'utf8')).toBe('admin');
		expect(builtVersion(root)).toBe('v1.9.0-abc1234');
	});

	it('refuse deux contenus sous un même nom', () => {
		const root = project({
			app: { ...VERSION, '_app/immutable/chunks/commun.js': 'version A' },
			pages: { ...VERSION, '_app/immutable/chunks/commun.js': 'version B' }
		});
		expect(() => mergeAppAssets(root)).toThrow(/contenus différents/);
	});

	it('refuse deux builds de versions différentes', () => {
		const root = project({
			app: { '_app/version.json': '{"version":"un"}', '_app/immutable/a.js': 'a' },
			pages: { '_app/version.json': '{"version":"deux"}' }
		});
		expect(() => mergeAppAssets(root)).toThrow(/Noms de version différents/);
		expect(() => builtVersion(root)).toThrow(/Build incohérent/);
	});

	it('écrit les configs des deux Workers hors du dépôt', () => {
		const root = project({ app: VERSION, pages: VERSION });
		mkdirSync(join(root, 'instances/exemple'), { recursive: true });
		writeFileSync(join(root, 'instances/exemple/wrangler.toml'), SITE_TOML);
		const paths = writeSplitConfigs({ slug: 'exemple', config: 'instances/exemple/wrangler.toml', rootDir: root });
		expect(paths.pages).toBe(join(root, '.lf-split/exemple/pages.json'));
		expect(JSON.parse(readFileSync(paths.gateway, 'utf8')).services[1]).toEqual({ binding: 'APP', service: 'exemple' });
	});
});
