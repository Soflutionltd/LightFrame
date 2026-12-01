/**
 * LIGHTFRAME — Recherche sur le site : ce que la page /search transmet au widget.
 */

export const SEARCH_PATH = '/search';

export interface SearchResult {
	kind: 'page' | 'post';
	title: string;
	/** Adresse dans la langue servie. */
	url: string;
	snippet: string;
	/** Date affichée d'un article ; vide pour une page. */
	dateLabel: string;
}

export interface SearchView {
	/** Texte saisi ; vide quand la page est ouverte sans recherche. */
	query: string;
	/** Saisie sans mot de deux lettres : rien n'est cherché. */
	tooShort: boolean;
	results: SearchResult[];
}
