/**
 * LIGHTFRAME — Réglages fins du thème d'un site : variables CSS `--lf-*` lues par les composants
 * publics (pied de page, cartes, articles, formulaire), chacune avec la valeur d'origine en repli.
 * Un site sans réglage s'affiche donc exactement comme avant.
 *
 * Les valeurs vont dans l'attribut `style` de la racine du site : tout ce qui pourrait sortir de la
 * déclaration ou charger une ressource est refusé.
 */

const NAME = /^--lf-[a-z0-9]+(?:-[a-z0-9]+)*$/;
const NAME_MAX = 48;
const VALUE_MAX = 200;
const FORBIDDEN_CHARS = /[;{}<>\\"'`]/;
const FORBIDDEN_WORDS = /(url|image-set|expression|var)\s*\(|@import|javascript:|\/\*|\*\//i;

export function isSiteCssVarName(name: string): boolean {
	return name.length <= NAME_MAX && NAME.test(name);
}

export function isSiteCssVarValue(value: string): boolean {
	const trimmed = value.trim();
	return trimmed.length > 0 && trimmed.length <= VALUE_MAX && !FORBIDDEN_CHARS.test(trimmed) && !FORBIDDEN_WORDS.test(trimmed);
}

/** Paires nom / valeur valides, dans l'ordre reçu ; les autres sont ignorées. */
export function siteCssVars(input: unknown): Array<[string, string]> {
	if (!input || typeof input !== 'object' || Array.isArray(input)) return [];
	return Object.entries(input as Record<string, unknown>)
		.filter((entry): entry is [string, string] => typeof entry[1] === 'string')
		.filter(([name, value]) => isSiteCssVarName(name) && isSiteCssVarValue(value))
		.map(([name, value]) => [name, value.trim()]);
}
