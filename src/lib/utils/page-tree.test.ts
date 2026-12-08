import { describe, expect, it } from 'vitest';
import { MAX_PAGE_DEPTH, PageTreeError, assertParentAllowed, descendantsOf, leafSlug, parentPrefix, slugUnder, treeRows, type TreePage } from './page-tree';

const page = (id: string, slug: string, parent_id: string | null = null, is_homepage = false): TreePage => ({ id, slug, parent_id, is_homepage });

const byId = (a: TreePage, b: TreePage) => a.id.localeCompare(b.id);

describe('adresses dans l’arborescence', () => {
	it('garde le dernier segment et le range sous le parent', () => {
		expect(leafSlug('/hebergement/suite/')).toBe('suite');
		expect(slugUnder('hebergement', 'autre/suite')).toBe('hebergement/suite');
		expect(slugUnder(null, 'hebergement/suite')).toBe('suite');
		expect(parentPrefix({ slug: 'hebergement/suite', parent_id: 'h' })).toBe('hebergement/');
		expect(parentPrefix({ slug: 'occasions/noel', parent_id: null })).toBe('');
	});
});

describe('treeRows', () => {
	it('place chaque page sous son parent, dans l’ordre donné', () => {
		const pages = [page('c', 'b/c', 'b'), page('b', 'b'), page('a', 'a'), page('d', 'b/d', 'b')];
		expect(treeRows(pages, byId).map((row) => [row.page.id, row.depth, row.childCount])).toEqual([
			['a', 0, 0],
			['b', 0, 2],
			['c', 1, 0],
			['d', 1, 0]
		]);
	});

	it('montre à la racine une page dont le parent manque, et les pages prises dans une boucle', () => {
		const pages = [page('orpheline', 'x/o', 'absent'), page('p', 'p', 'q'), page('q', 'q', 'p')];
		const rows = treeRows(pages, byId);
		expect(rows.map((row) => row.page.id).sort()).toEqual(['orpheline', 'p', 'q']);
		expect(rows.find((row) => row.page.id === 'orpheline')?.depth).toBe(0);
	});
});

describe('assertParentAllowed', () => {
	const site = [page('home', '', null, true), page('a', 'a'), page('b', 'a/b', 'a'), page('c', 'a/b/c', 'b')];
	const refused = (fn: () => void) => {
		try {
			fn();
		} catch (err) {
			return err instanceof PageTreeError ? err.reason : 'other';
		}
		return null;
	};

	it('accepte un rangement valable et la racine', () => {
		expect(refused(() => assertParentAllowed(site, 'c', 'a', false))).toBeNull();
		expect(refused(() => assertParentAllowed(site, 'b', null, false))).toBeNull();
		expect(refused(() => assertParentAllowed(site, null, 'c', false))).toBeNull();
	});

	it('refuse boucle, page elle-même, page d’accueil et parent inconnu', () => {
		expect(refused(() => assertParentAllowed(site, 'a', 'c', false))).toBe('parent_cycle');
		expect(refused(() => assertParentAllowed(site, 'a', 'a', false))).toBe('parent_self');
		expect(refused(() => assertParentAllowed(site, 'a', 'home', false))).toBe('parent_homepage');
		expect(refused(() => assertParentAllowed(site, 'home', 'a', true))).toBe('homepage_child');
		expect(refused(() => assertParentAllowed(site, 'a', 'absent', false))).toBe('parent_missing');
	});

	it('compte la hauteur de la branche déplacée dans la profondeur', () => {
		const chain = Array.from({ length: MAX_PAGE_DEPTH }, (_, i) => page(`n${i}`, `n${i}`, i === 0 ? null : `n${i - 1}`));
		const branch = [page('x', 'x'), page('y', 'x/y', 'x')];
		const pages = [...chain, ...branch];
		// Sous le dernier niveau : plus aucune place.
		expect(refused(() => assertParentAllowed(pages, null, `n${MAX_PAGE_DEPTH - 1}`, false))).toBe('depth');
		// Une branche de deux niveaux sous l'avant-dernier dépasserait aussi.
		expect(refused(() => assertParentAllowed(pages, 'x', `n${MAX_PAGE_DEPTH - 2}`, false))).toBe('depth');
		expect(refused(() => assertParentAllowed(pages, 'x', `n${MAX_PAGE_DEPTH - 3}`, false))).toBeNull();
	});
});

describe('descendantsOf', () => {
	it('rend toute la branche, parents avant enfants, sans tourner sur une boucle', () => {
		const pages = [page('a', 'a'), page('b', 'a/b', 'a'), page('c', 'a/b/c', 'b'), page('p', 'p', 'q'), page('q', 'q', 'p')];
		expect(descendantsOf(pages, 'a').map((p) => p.id)).toEqual(['b', 'c']);
		expect(descendantsOf(pages, 'p').map((p) => p.id)).toEqual(['q']);
	});
});
