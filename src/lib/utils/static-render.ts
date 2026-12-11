/**
 * LIGHTFRAME — Pages publiques servies sans hydratation (zéro framework chez le visiteur).
 *
 * Une page de site dont tous les blocs savent vivre sans Svelte est envoyée en HTML et CSS, avec
 * le seul petit script du site (`site-runtime`) intégré à la page : ni le client SvelteKit, ni les
 * données sérialisées pour l'hydratation, ni les préchargements de modules.
 *
 * L'aperçu du constructeur, l'édition en place et les pages à formulaire restent hydratés : même
 * HTML, mêmes comportements (`initSite`), donc ce que l'on édite est ce que voit le visiteur.
 */
import type { Block } from '#lib/types/index.js';
import { EXTENSION_STATIC_SAFE_COMPONENTS } from '#lib/extensions/widgets.js';

/**
 * Blocs dont le rendu serveur suffit : aucun état, et des comportements pris en charge par
 * `site-runtime`. Un bloc absent de cette liste (bloc d'extension, bloc inconnu) garde la page
 * hydratée.
 */
const CORE_STATIC_SAFE_COMPONENTS = [
	'Hero',
	'Text',
	'Heading',
	'Button',
	'Image',
	'Section',
	'Container',
	'Spacer',
	'Divider',
	'BlogList',
	'BlogPost',
	'CollectionGrid',
	'Grid',
	'Gallery',
	'HeroPremium',
	'Marquee',
	'PressWall',
	'Figures',
	'SplitFeature',
	'SiteSearch',
	// Blocs de chrome (Template Parts) et médias légers : 100 % HTML/CSS + site-runtime.
	'SiteLogo',
	'NavMenu',
	'LanguageSwitcher',
	'SideRail',
	'FadeSlider',
	'Video',
	// Formulaire : envoi natif du navigateur, contrôle anti-robot posé par le script du site.
	'InquiryForm',
	// Blocs de design essentiels (100 % HTML/CSS natif, zéro hydratation)
	'Accordion',
	'Tabs',
	'IconCards',
	'Testimonials',
	'PricingTable',
	'AnnouncementBar',
	'SocialLinks',
	'Embed',
	'CustomForm',
	'CollectionLoop',
	'SyncedPart'
] as const;

/** Core widgets plus extension blocks declared via the extension widget registry. */
export const STATIC_SAFE_COMPONENTS: ReadonlySet<string> = new Set([
	...CORE_STATIC_SAFE_COMPONENTS,
	...EXTENSION_STATIC_SAFE_COMPONENTS
]);

/** Vrai si tous les blocs, enfants compris, se passent d'hydratation. */
export function blocksAreStaticSafe(blocks: readonly Block[]): boolean {
	return blocks.every(
		(block) => STATIC_SAFE_COMPONENTS.has(block.component) && blocksAreStaticSafe(block.children ?? [])
	);
}

const MODULE_PRELOAD = /<link\b[^>]*\brel="modulepreload"[^>]*>\s*/g;
/** Feuilles CSS des composants d'aperçu chargés en paresseux, jamais montés sur une page statique. */
const PREVIEW_STYLESHEETS =
	/<link\b(?=[^>]*\brel="stylesheet")(?=[^>]*\bhref="[^"]*\/(?:LiveDraft|PreviewComments|PreviewShell)\.[^"]+\.css")[^>]*>\s*/g;
/** Script de démarrage de SvelteKit : le seul <script> sans attribut qui référence `__sveltekit_`. */
const KIT_START = /<script>\s*\{\s*__sveltekit_[\s\S]*?<\/script>\s*/;
const SERIALIZED_FETCH = /<script type="application\/json" data-sveltekit-fetched[\s\S]*?<\/script>\s*/g;

/**
 * Thème clair ou sombre posé avant le premier affichage, comme le fait `ThemeController` sur les
 * pages hydratées (même clé de stockage).
 */
const THEME_SCRIPT =
	"<script>try{var t=localStorage.getItem('lightframe-theme');document.documentElement.dataset.theme=t==='light'||t==='dark'?t:matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light'}catch(e){}</script>";

/**
 * Navigation rapide sans JavaScript : le navigateur précharge la page d'un lien interne dès qu'on
 * le survole ou qu'on commence à appuyer dessus (Speculation Rules ; ignoré par les navigateurs qui
 * ne les connaissent pas). Seul le document est chargé d'avance : rien n'est exécuté, donc aucune
 * page vue n'est comptée avant la vraie visite. L'admin et les API ne sont jamais préchargés.
 */
const SPECULATION_RULES = `<script type="speculationrules">${JSON.stringify({
	prefetch: [
		{
			where: {
				and: [
					{ href_matches: '/*' },
					{ not: { href_matches: ['/admin', '/admin/*', '/app/*', '/api/*', '/r2/*', '/feed'] } },
					{ not: { selector_matches: '[download], [rel~="nofollow"], [target="_blank"]' } }
				]
			},
			eagerness: 'moderate'
		}
	]
})}</script>`;

/**
 * Retire du HTML rendu tout ce qui sert à l'hydratation et y intègre le script du site.
 * Lève une erreur si le script de démarrage de SvelteKit n'est pas trouvé : mieux vaut une page
 * hydratée qu'une page à moitié nettoyée (l'appelant garde alors le HTML d'origine).
 */
export function toStaticHtml(html: string, runtime: string): string {
	if (!KIT_START.test(html)) throw new Error('Script de démarrage SvelteKit introuvable dans la page');
	const inline = `<script type="module">${runtime.replaceAll('</script', '<\\/script')}</script>`;
	return html
		.replace(MODULE_PRELOAD, '')
		.replace(PREVIEW_STYLESHEETS, '')
		.replace(SERIALIZED_FETCH, '')
		.replace(KIT_START, '')
		.replace(' data-sveltekit-preload-data="hover"', '')
		.replace('</head>', () => `${THEME_SCRIPT}${SPECULATION_RULES}</head>`)
		.replace('</body>', () => `${inline}</body>`);
}
