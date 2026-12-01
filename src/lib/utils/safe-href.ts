/**
 * LIGHTFRAME — Adresses de lien qui exécutent du code au lieu de mener quelque part.
 *
 * Un lien saisi dans un menu ou dans un bloc part tel quel dans la page publique. Les navigateurs
 * ignorent les espaces, tabulations et retours à la ligne glissés dans le schéma (`java\tscript:`) :
 * ils sont retirés avant le contrôle.
 */
import { safeImageSrc } from '#lib/utils/rich-text.js';

const EXECUTABLE = /^(?:(?:javascript|vbscript):|data:text\/html)/i;

export function isExecutableUrl(value: string): boolean {
	return EXECUTABLE.test(value.replace(/[\s\u0000-\u001f\u007f]/g, ''));
}

/**
 * Adresse à mettre dans un `href` du site public : un lien qui exécuterait du code est remplacé par
 * une ancre sans effet. Le reste passe tel quel, y compris les adresses relatives des contenus existants.
 */
export function renderableHref(value: string | null | undefined): string {
	if (!value) return '#';
	return isExecutableUrl(value) ? '#' : value;
}

/**
 * Valeur CSS `url("…")` pour une image de fond, ou `null` si l'adresse n'est pas une adresse d'image
 * admise. Les caractères qui fermeraient la valeur et ajouteraient des déclarations (`"`, `\`, `)`,
 * `;`, retours à la ligne) sont refusés ou encodés : rien d'autre qu'une adresse n'entre dans le style.
 */
export function cssImageUrl(value: string | null | undefined): string | null {
	const src = safeImageSrc(value);
	if (src === null || /["\\;<>\n\r]/.test(src)) return null;
	return `url("${src.replace(/[()\s']/g, (character) => encodeURIComponent(character).replace(/[()']/g, (c) => `%${c.charCodeAt(0).toString(16)}`))}")`;
}
