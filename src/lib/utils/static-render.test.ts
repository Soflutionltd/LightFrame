import { describe, expect, it } from 'vitest';
import type { Block } from '#lib/types/index.js';
import { blocksAreStaticSafe, toStaticHtml } from './static-render.js';

const block = (component: string, children?: Block[]): Block => ({ id: component, component, props: {}, styles: {}, children });

const PAGE = `<!doctype html>
<html lang="fr">
	<head>
		<link href="./_app/immutable/entry/start.abc.js" rel="modulepreload">
		<link href="./_app/immutable/assets/0.css" rel="stylesheet">
		<link href="./_app/immutable/assets/LiveDraft.CZkTZAKc.css" rel="stylesheet">
		<link href="./_app/immutable/assets/PreviewComments.Br0YxFT7.css" rel="stylesheet">
		<link rel="stylesheet" href="./_app/immutable/assets/PreviewShell.DBfwzJIR.css">
		<script type="application/ld+json">{"@type":"WebSite"}</script>
	</head>
	<body data-sveltekit-preload-data="hover">
		<div style="display: contents"><main>Bonjour</main>
			<script>
				{
					__sveltekit_abc = { base: "" };
					import("./_app/immutable/entry/start.abc.js").then((kit) => kit.start());
				}
			</script>
		</div>
	</body>
</html>`;

describe('blocksAreStaticSafe', () => {
	it('accepte une page de blocs sans interaction, enfants compris', () => {
		expect(blocksAreStaticSafe([block('Section', [block('Heading'), block('Figures')]), block('Marquee')])).toBe(true);
	});

	it('garde hydratée une page avec un bloc inconnu, même imbriqué', () => {
		expect(blocksAreStaticSafe([block('Section', [block('Container', [block('BlocInconnu')])])])).toBe(false);
	});

	it('accepte un formulaire de contact, envoyé par le navigateur', () => {
		expect(blocksAreStaticSafe([block('Section', [block('InquiryForm')])])).toBe(true);
	});

	it('garde hydratée une page avec un bloc inconnu (extension)', () => {
		expect(blocksAreStaticSafe([block('Heading'), block('BlocDUneExtension')])).toBe(false);
	});
});

describe('toStaticHtml', () => {
	const html = toStaticHtml(PAGE, 'console.log("$& $1 </script>")');

	it('retire le client SvelteKit et ses préchargements', () => {
		expect(html).not.toContain('modulepreload');
		expect(html).not.toContain('__sveltekit_');
		expect(html).not.toContain('data-sveltekit-preload-data');
	});

	it('garde le contenu, les styles et les données structurées', () => {
		expect(html).toContain('<main>Bonjour</main>');
		expect(html).toContain('0.css');
		expect(html).toContain('rel="stylesheet"');
		expect(html).toContain('application/ld+json');
	});

	it('retire les feuilles CSS des composants d’aperçu jamais montés en statique', () => {
		expect(html).not.toContain('LiveDraft.');
		expect(html).not.toContain('PreviewComments.');
		expect(html).not.toContain('PreviewShell.');
	});

	it('intègre le script du site tel quel, sans fermer la balise trop tôt', () => {
		expect(html).toContain('<script type="module">console.log("$& $1 <\\/script>")</script></body>');
	});

	it('pose le thème avant le premier affichage', () => {
		expect(html).toMatch(/lightframe-theme[\s\S]*<\/head>/);
	});

	it('annonce le préchargement des liens internes, hors admin et API', () => {
		const rules = JSON.parse(html.match(/<script type="speculationrules">(.*?)<\/script>/)?.[1] ?? '{}');
		expect(rules.prefetch[0].eagerness).toBe('moderate');
		expect(rules.prefetch[0].where.and[1].not.href_matches).toContain('/admin/*');
	});

	it('refuse une page sans script de démarrage, que l’appelant sert alors hydratée', () => {
		expect(() => toStaticHtml('<html><head></head><body></body></html>', '')).toThrow();
	});
});
