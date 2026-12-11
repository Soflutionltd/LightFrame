/**
 * LIGHTFRAME — Assainissement du CSS personnalisé administrateur (`global_styles.customCss`).
 *
 * Ce CSS est injecté dans un `<style>` côté SSR pour les ajustements fins de thème.
 * Il est strictement réservé aux rôles admin/owner et filtré ici pour empêcher :
 *  - toute sortie de balise `<style>` (`</style`, `<script`, `<`) ;
 *  - tout chargement de feuille externe (`@import`) ;
 *  - toute exécution de script (`expression(`, `javascript:`, `vbscript:`, `-moz-binding`, `behavior:`) ;
 *  - tout appel réseau externe via `url(...)` (seuls les chemins internes `/r2/...` ou `/...` sont tolérés).
 */

export const CUSTOM_CSS_MAX_BYTES = 32 * 1024;

const FORBIDDEN_PATTERNS: ReadonlyArray<RegExp> = [
	/<\s*\/?\s*style\b[^>]*>/gi,
	/<\s*\/?\s*script\b[^>]*>/gi,
	/<\s*\/?\s*style\b/gi,
	/<\s*\/?\s*script\b/gi,
	/@import\b[^;\n]*;?/gi,
	/expression\s*\([^)]*\)/gi,
	/javascript\s*:/gi,
	/vbscript\s*:/gi,
	/behavior\s*:[^;\n}]*;?/gi,
	/-moz-binding\s*:[^;\n}]*;?/gi
];

/** Retire toute règle `url(...)` qui pointe vers un hôte externe ou un schéma non sûr. */
function stripUnsafeUrls(css: string): string {
	return css.replace(/url\s*\(\s*(['"]?)([^)'"]+)\1\s*\)/gi, (match, _quote: string, rawTarget: string) => {
		const target = rawTarget.trim();
		if (target.startsWith('/') && !target.startsWith('//')) return match;
		if (target.startsWith('#')) return match;
		return 'none';
	});
}

/**
 * Assainit le CSS personnalisé pour un rendu sûr dans `<style>`.
 * Retourne une chaîne vide si l'entrée est absente ou ne contient rien d'utile.
 */
export function sanitizeCustomCss(input: unknown): string {
	if (typeof input !== 'string') return '';
	let css = input.replace(/\0/g, '').trim();
	if (!css) return '';
	if (css.length > CUSTOM_CSS_MAX_BYTES) {
		css = css.slice(0, CUSTOM_CSS_MAX_BYTES);
	}
	for (const pattern of FORBIDDEN_PATTERNS) {
		css = css.replace(pattern, '');
	}
	// Bloque tout chevron HTML résiduel pouvant casser le contexte `<style>` dans un parser permissif.
	css = css.replace(/<\//g, '');
	css = stripUnsafeUrls(css);
	return css.trim();
}
