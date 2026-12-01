/**
 * Garde-fou : `toStaticHtml` retire le client SvelteKit en s'appuyant sur la forme du HTML que
 * SvelteKit produit. SvelteKit n'offre pas de réglage par requête (`csr` est fixé par route), donc
 * cette forme est lue ici dans la version installée : si une mise à jour la change, ces tests
 * échouent au lieu de laisser le mode sans hydratation se désactiver en silence.
 */
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { toStaticHtml } from './static-render.js';

const kitRoot = dirname(createRequire(import.meta.url).resolve('@sveltejs/kit/package.json'));
const read = (file: string) => readFileSync(join(kitRoot, file), 'utf8');
const render = read('src/runtime/server/page/render.js');

describe('forme du HTML de SvelteKit dont dépend toStaticHtml', () => {
	it('le script de démarrage est un <script> sans autre attribut qu’un nonce, ouvert par un bloc', () => {
		expect(render).toContain('const init_app = `\n\t\t\t\t{\n');
		expect(render).toMatch(/body \+= `\\n\\t\\t\\t<script\$\{\s*csp\.script_needs_nonce \? ` nonce="\$\{csp\.nonce\}"` : ''\s*\}>\$\{init_app\}<\/script>/);
	});

	it('ce bloc commence par le global `__sveltekit_…`', () => {
		expect(render).toContain('const global = __SVELTEKIT_GLOBAL_NAME__;');
		expect(render).toMatch(/blocks\.push\(`\$\{global\} = \{/);
		expect(read('src/exports/vite/index.js')).toContain('__sveltekit_');
	});

	it('les modules sont préchargés par des liens rel="modulepreload"', () => {
		expect(render).toContain(`add_preload(path, ['rel="modulepreload"'])`);
	});

	it('une page écrite comme le fait cette version est bien nettoyée', () => {
		const page = `<html><head><link href="./_app/immutable/entry/start.js" rel="modulepreload"></head><body>
			<script>
				{
					__sveltekit_1abc = {
						base: ""
					};
				}
			</script>
		</body></html>`;
		const html = toStaticHtml(page, '');
		expect(html).not.toContain('__sveltekit_');
		expect(html).not.toContain('modulepreload');
	});
});
