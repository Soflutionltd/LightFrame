import { describe, expect, it } from 'vitest';
import { blogListCount, blogPageHref, paginationItems, parseBlogPage, postSummary, postUrlPath } from './blog';
import type { Block } from '#lib/types/index.js';

describe('adresses du blog', () => {
	it('encode le slug et omet ?page=1', () => {
		expect(postUrlPath('été 2026')).toBe('/blog/%C3%A9t%C3%A9%202026');
		expect(blogPageHref(1)).toBe('/blog');
		expect(blogPageHref(3)).toBe('/blog?page=3');
	});

	it('ne lit ?page= que comme un entier positif', () => {
		expect(parseBlogPage(null)).toBe(1);
		expect(parseBlogPage('2')).toBe(2);
		for (const raw of ['0', '-1', '1.5', 'abc', '', '02', '999999']) expect(parseBlogPage(raw)).toBeNull();
	});
});

describe('résumé d’un article', () => {
	it('garde le chapô saisi', () => {
		expect(postSummary('  Chapô.  ', 'Texte')).toBe('Chapô.');
	});

	it('coupe le texte au dernier mot avant 160 caractères', () => {
		const content = `${'mot '.repeat(60)}fin`;
		const summary = postSummary('', content);
		expect(summary.length).toBeLessThanOrEqual(161);
		expect(summary.endsWith('mot…')).toBe(true);
		expect(postSummary('', 'Court\n\ntexte')).toBe('Court texte');
	});
});

describe('blocs BlogList d’une page', () => {
	const block = (component: string, props: Record<string, unknown> = {}, children?: Block[]): Block =>
		({ id: component + JSON.stringify(props), component, props, styles: {}, children }) as Block;

	it('prend le plus grand nombre demandé, borné, y compris dans les sections', () => {
		expect(blogListCount([block('Text')])).toBe(0);
		expect(blogListCount([block('Section', {}, [block('BlogList')])])).toBe(3);
		expect(blogListCount([block('BlogList', { count: 6 }), block('BlogList', { count: 2 })])).toBe(6);
		expect(blogListCount([block('BlogList', { count: 500 })])).toBe(50);
		expect(blogListCount([block('BlogList', { count: 0 })])).toBe(1);
	});
});

describe('pagination', () => {
	it('montre les extrémités et les voisines, avec un trou au besoin', () => {
		expect(paginationItems(1, 1)).toEqual([1]);
		expect(paginationItems(2, 3)).toEqual([1, 2, 3]);
		expect(paginationItems(1, 10)).toEqual([1, 2, 'gap', 10]);
		expect(paginationItems(5, 10)).toEqual([1, 'gap', 4, 5, 6, 'gap', 10]);
		expect(paginationItems(3, 10)).toEqual([1, 2, 3, 4, 'gap', 10]);
	});
});
