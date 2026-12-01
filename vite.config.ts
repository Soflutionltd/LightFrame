import adapter from '@sveltejs/adapter-cloudflare';
import { paraglideVitePlugin } from '@inlang/paraglide-js';
import { vitePreprocess } from '@sveltejs/vite-plugin-svelte';
import { readFileSync } from 'node:fs';
import { sveltekit } from '@sveltejs/kit/vite';
import tailwindcss from '@tailwindcss/vite';
import { build, defineConfig, minify, type Plugin } from 'vite';
import { fileURLToPath } from 'node:url';
import { paraglideOptions } from './i18n.config.js';

const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as {
	version: string;
};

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
		paraglideVitePlugin(paraglideOptions),
		sveltekit({
			preprocess: vitePreprocess(),
			adapter: adapter(),
			// Le refus des formulaires venus d'un autre site est fait dans hooks.server.ts (lib/server/csrf.ts) :
			// celui de SvelteKit n'a pas d'exception pour l'échange de code OAuth des assistants IA.
			csrf: { trustedOrigins: ['*'] },
			// Une nouvelle version installée par la flotte est repérée en une minute (bannière de l'admin).
			version: { pollInterval: 60_000 }
		}),
		tailwindcss()
	],
	// Version installée, lue par l'admin et par le déploiement de flotte.
	define: {
		__LF_VERSION__: JSON.stringify(pkg.version)
	},
	optimizeDeps: {
		include: ['@lucide/svelte', 'gsap', 'gsap/ScrollTrigger']
	},
	// En développement, le serveur tourne dans workerd avec ses dépendances pré-assemblées. SvelteKit
	// ne doit pas l'être : il existerait en double, et chaque `redirect()` ou `error()` de l'application
	// ne serait plus reconnu par le serveur (réponse 500 à la place de la redirection).
	ssr: {
		optimizeDeps: { exclude: ['@sveltejs/kit'] }
	},
	server: {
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
