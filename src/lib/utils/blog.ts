/**
 * LIGHTFRAME — Articles tels que les voit le public : adresses, résumé, pagination.
 */

import type { Block } from '#lib/types/index.js';
import type { RichDoc } from './rich-text';

export const BLOG_PATH = '/blog';
/** Nombre d'articles d'un bloc BlogList sans réglage, et plafond d'une requête. */
export const BLOG_LIST_DEFAULT_COUNT = 3;
export const BLOG_LIST_MAX_COUNT = 50;
const SUMMARY_LENGTH = 160;

export interface PublicPost {
	id: string;
	slug: string;
	url: string;
	title: string;
	/** Chapô saisi, sinon début du texte. */
	summary: string;
	image: string;
	category: string;
	tags: string[];
	/** Première mise en ligne (ISO) et son libellé selon les réglages du site. */
	dateIso: string;
	dateLabel: string;
	updatedAt: string;
}

export interface PublicPostDetail extends PublicPost {
	/** Texte seul de l'article. */
	content: string;
	/** Corps structuré, rendu en HTML par le bloc BlogPost ; null pour un article en texte brut. */
	contentDoc: RichDoc | null;
}

export interface BlogPaging {
	page: number;
	pageCount: number;
	total: number;
}

export function postUrlPath(slug: string): string {
	return `${BLOG_PATH}/${encodeURIComponent(slug)}`;
}

export function blogPageHref(page: number): string {
	return page <= 1 ? BLOG_PATH : `${BLOG_PATH}?page=${page}`;
}

/** Numéro de page de `?page=` ; `null` si la valeur n'en est pas un. */
export function parseBlogPage(raw: string | null): number | null {
	if (raw === null) return 1;
	if (!/^[1-9]\d{0,4}$/.test(raw)) return null;
	return Number(raw);
}

export function postSummary(excerpt: string, content: string): string {
	const written = excerpt.trim();
	if (written) return written;
	const text = content.replace(/\s+/g, ' ').trim();
	if (text.length <= SUMMARY_LENGTH) return text;
	const cut = text.slice(0, SUMMARY_LENGTH);
	const lastSpace = cut.lastIndexOf(' ');
	return `${(lastSpace > SUMMARY_LENGTH / 2 ? cut.slice(0, lastSpace) : cut).replace(/[\s,;:.]+$/, '')}…`;
}

/** Articles demandés par les blocs BlogList de la page, 0 s'il n'y en a aucun. */
export function blogListCount(blocks: Block[]): number {
	let wanted = 0;
	const visit = (list: Block[]) => {
		for (const block of list) {
			if (block.component.toLowerCase() === 'bloglist') {
				const count = Number(block.props?.count ?? BLOG_LIST_DEFAULT_COUNT);
				const safe = Number.isFinite(count) ? Math.round(count) : BLOG_LIST_DEFAULT_COUNT;
				wanted = Math.max(wanted, Math.min(Math.max(safe, 1), BLOG_LIST_MAX_COUNT));
			}
			if (block.children?.length) visit(block.children);
		}
	};
	visit(blocks);
	return wanted;
}

/** Numéros affichés par la pagination : premier, dernier, voisins de la page courante, `gap` entre deux. */
export function paginationItems(page: number, pageCount: number): Array<number | 'gap'> {
	const shown = new Set([1, pageCount, page - 1, page, page + 1].filter((n) => n >= 1 && n <= pageCount));
	const sorted = [...shown].sort((a, b) => a - b);
	const items: Array<number | 'gap'> = [];
	for (const n of sorted) {
		const previous = items[items.length - 1];
		if (typeof previous === 'number' && n - previous > 1) items.push(n - previous === 2 ? n - 1 : 'gap');
		items.push(n);
	}
	return items;
}
