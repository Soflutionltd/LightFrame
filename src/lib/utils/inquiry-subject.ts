/**
 * LIGHTFRAME — Sujet d'une demande passé par l'adresse.
 *
 * Le bouton « Demander cette œuvre » d'une fiche ouvre le formulaire avec l'œuvre déjà inscrite :
 * `?subject=<artiste, n°, titre…>#lf-inquiry`. Lu côté serveur, donc sans JavaScript.
 */
import { INQUIRY_LIMITS } from './inquiry-validation.js';

export const SUBJECT_PARAM = 'subject';
/** Ancre posée sur le formulaire de demande. */
export const INQUIRY_ANCHOR = 'lf-inquiry';

/** Adresse du formulaire avec le sujet. `formPage` vide : le formulaire est sur la page courante. */
export function inquiryHref(formPage: string, subject: string): string {
	const path = formPage.trim().split(/[?#]/)[0];
	// « contact » saisi sans barre : chemin du site, pas un lien relatif à la page courante.
	const page = path && !/^(\/|https?:\/\/)/i.test(path) ? `/${path}` : path;
	return `${page}?${SUBJECT_PARAM}=${encodeURIComponent(subject)}#${INQUIRY_ANCHOR}`;
}

/** Sujet lu dans l'adresse : texte brut, borné, espaces resserrés. Il est écrit par le visiteur. */
export function subjectFromUrl(url: { searchParams: Pick<URLSearchParams, 'get'> }): string {
	const raw = url.searchParams.get(SUBJECT_PARAM) ?? '';
	// Ni caractère de contrôle ni marque d'écriture invisible (sens de lecture inversé) dans ce que lira la galerie.
	return raw
		.replace(/[\p{Cc}\p{Cf}]+/gu, ' ')
		.replace(/\s+/g, ' ')
		.trim()
		.slice(0, INQUIRY_LIMITS.subjectLabel);
}
