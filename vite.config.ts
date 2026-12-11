import adapter from '@sveltejs/adapter-cloudflare';
import { paraglideVitePlugin } from '@inlang/paraglide-js';
import { vitePreprocess } from '@sveltejs/vite-plugin-svelte';
import { readFileSync } from 'node:fs';
import { sveltekit } from '@sveltejs/kit/vite';
import tailwindcss from '@tailwindcss/vite';
import { build, defineConfig, minify, type Plugin } from 'vite';
import { fileURLToPath } from 'node:url';
import { paraglideOptions } from './i18n.config.js';
import { preparePagesRoutes } from './scripts/build/route-targets.mjs';

/**
 * Sortie construite : l'application complète (défaut), ou « pages », le Worker public léger
 * (`npm run build:pages`, voir scripts/build/route-targets.mjs).
 */
const buildTarget = process.env.LF_BUILD_TARGET ?? 'app';
if (buildTarget !== 'app' && buildTarget !== 'pages') {
	throw new Error(`LF_BUILD_TARGET inconnu : « ${buildTarget} » (attendu : app ou pages)`);
}
const pagesBuild = buildTarget === 'pages';
/** Nom de version commun aux deux sorties d'un même déploiement (voir `version` plus bas). */
const buildId = process.env.LF_BUILD_ID;
if (pagesBuild && !buildId) {
	throw new Error("LF_BUILD_ID manquant : la sortie « pages » doit porter le même nom de version que l'application construite avec elle");
}
const ROOT_DIR = fileURLToPath(new URL('./', import.meta.url));

const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as {
	version: string;
};

const lingojetDir = new URL('./node_modules/lingojet/', import.meta.url);
const lingojetVersion = (JSON.parse(readFileSync(new URL('package.json', lingojetDir), 'utf8')) as { version: string }).version;
/** Sous `_app/immutable` : gardé indéfiniment par le navigateur, l'adresse change avec la version. */
const LINGOJET_BASE = `/_app/immutable/lingojet/${lingojetVersion}`;
const LINGOJET_FILES: Record<string, string> = {
	'src/index.js': 'text/javascript',
	'src/worker.js': 'text/javascript',
	'wasm/lingojet.js': 'text/javascript',
	'wasm/lingojet_bg.wasm': 'application/wasm',
	'wasm/lingojet-relaxed_bg.wasm': 'application/wasm'
};

/**
 * Publie le moteur de traduction Lingojet tel quel, à côté de l'application. Ses fichiers se
 * chargent entre eux par adresse relative (le Web Worker, puis le WebAssembly) : assemblés dans un
 * bundle, ils ne se retrouveraient plus. La page Traductions les importe à la demande, par leur
 * adresse (`__LF_LINGOJET_BASE__`).
 */
function lingojetAssets(): Plugin {
	return {
		name: 'lf-lingojet-assets',
		configureServer(server) {
			server.middlewares.use((request, response, next) => {
				const path = (request.url ?? '').split('?')[0];
				const file = path.startsWith(`${LINGOJET_BASE}/`) ? path.slice(LINGOJET_BASE.length + 1) : '';
				if (!(file in LINGOJET_FILES)) return next();
				response.setHeader('Content-Type', LINGOJET_FILES[file]);
				response.end(readFileSync(new URL(file, lingojetDir)));
			});
		},
		generateBundle() {
			if (this.environment.name !== 'client') return;
			for (const file of Object.keys(LINGOJET_FILES)) {
				this.emitFile({ type: 'asset', fileName: `${LINGOJET_BASE.slice(1)}/${file}`, source: readFileSync(new URL(file, lingojetDir)) });
			}
		}
	};
}

const SITE_RUNTIME_ID = 'virtual:lf-site-runtime';
const SITE_RUNTIME_DIR = fileURLToPath(new URL('./src/lib/site-runtime/', import.meta.url));

/**
 * Compile `src/lib/site-runtime/inline.ts` en un seul fichier minifié et l'expose comme chaîne :
 * c'est le script intégré aux pages publiques servies sans hydratation.
 */
function siteRuntime(): Plugin {
	return {
		name: 'lf-site-runtime',
		resolveId(id) {
			return id === SITE_RUNTIME_ID ? `\0${SITE_RUNTIME_ID}` : undefined;
		},
		async load(id) {
			if (id !== `\0${SITE_RUNTIME_ID}`) return undefined;
			for (const file of ['inline.ts', 'runtime.ts', 'analytics.ts', '../utils/turnstile-client.ts']) {
				this.addWatchFile(`${SITE_RUNTIME_DIR}${file}`);
			}
			const result = await build({
				configFile: false,
				logLevel: 'error',
				build: {
					write: false,
					minify: true,
					target: 'es2022',
					lib: { entry: `${SITE_RUNTIME_DIR}inline.ts`, formats: ['es'], fileName: 'site-runtime' }
				}
			});
			const output = (Array.isArray(result) ? result[0] : result) as { output: Array<{ type: string; code?: string }> };
			const chunks = output.output.filter((item) => item.type === 'chunk');
			const code = chunks[0]?.code;
			if (chunks.length !== 1 || !code) throw new Error('lf-site-runtime : un seul fichier de sortie attendu');
			// Le format bibliothèque garde les retours à la ligne : seconde passe pour un script compact.
			const compact = await minify('site-runtime.js', code, { module: true });
			if (compact.errors.length > 0) throw new Error(`lf-site-runtime : ${compact.errors[0]?.message ?? 'minification impossible'}`);
			return `export default ${JSON.stringify(compact.code.trim())};`;
		}
	};
}

export default defineConfig({
	plugins: [
		siteRuntime(),
		lingojetAssets(),
		paraglideVitePlugin(paraglideOptions),
		sveltekit({
			preprocess: vitePreprocess(),
			// La sortie « pages » a ses propres routes (recopiées des routes publiques), son propre
			// dossier de build et sa configuration d'adaptateur : les deux builds ne se marchent pas dessus.
			adapter: adapter(pagesBuild ? { config: 'scripts/build/wrangler.pages.toml' } : {}),
			...(pagesBuild ? { outDir: '.svelte-kit-pages', files: { routes: preparePagesRoutes(ROOT_DIR) } } : {}),
			// Le refus des formulaires venus d'un autre site est fait dans hooks.server.ts (lib/server/csrf.ts) :
			// celui de SvelteKit n'a pas d'exception pour l'échange de code OAuth des assistants IA.
			csrf: { trustedOrigins: ['*'] },
			// Une nouvelle version installée par la flotte est repérée en une minute (bannière de l'admin).
			// Sur Cloudflare, `/_app/version.json` peut venir de l'un ou l'autre Worker : les deux sorties
			// d'un même déploiement portent donc le même nom de version (LF_BUILD_ID), sinon chacune
			// croirait l'autre plus récente. Sans LF_BUILD_ID, nom par défaut de SvelteKit (heure du build).
			version: { pollInterval: 60_000, ...(buildId ? { name: buildId } : {}) }
		}),
		tailwindcss()
	],
	// Version installée, lue par l'admin et par le déploiement de flotte.
	define: {
		__LF_VERSION__: JSON.stringify(pkg.version),
		__LF_BUILD_TIME__: JSON.stringify(new Date().toISOString()),
		__LF_PAGES_BUILD__: JSON.stringify(pagesBuild),
		__LF_LINGOJET_BASE__: JSON.stringify(LINGOJET_BASE)
	},
	// Sortie « pages » : personne n'y est connecté, l'authentification n'y est pas embarquée.
	resolve: pagesBuild
		? { alias: [{ find: /^#lib\/server\/auth-instance\.js$/, replacement: `${ROOT_DIR}src/lib/server/auth-instance.pages.ts` }] }
		: {},
	optimizeDeps: {
		include: ['@lucide/svelte', 'gsap', 'gsap/ScrollTrigger']
	},
	// En développement, le serveur tourne dans workerd avec ses dépendances pré-assemblées. SvelteKit
	// ne doit pas l'être : il existerait en double, et chaque `redirect()` ou `error()` de l'application
	// ne serait plus reconnu par le serveur (réponse 500 à la place de la redirection).
	// @better-auth/core et @opentelemetry/api sont compilés avec le serveur : laissés externes,
	// @better-auth/core génère un warning wrangler (ignored-bare-import) et @opentelemetry/api
	// casse le bundling esbuild hors du dépôt (instances clients, auto-hébergement).
	ssr: {
		optimizeDeps: { exclude: ['@sveltejs/kit'] },
		noExternal: ['@better-auth/core', '@opentelemetry/api']
	},
	server: {
		watch: {
			ignored: ['**/mobile/**']
		},
		warmup: {
			clientFiles: [
				'src/lib/components/app/AppSidebar.svelte',
				'src/lib/components/app/AppTopbar.svelte',
				'src/routes/app/sites/[siteId]/+page.svelte',
				'src/routes/app/sites/[siteId]/pages/+page.svelte',
				'src/routes/app/sites/[siteId]/media/+page.svelte',
				'src/routes/app/sites/[siteId]/settings/+page.svelte'
			]
		}
	}
});
