import { describe, expect, it } from 'vitest';
import { BlockTreeError, MAX_BLOCK_DEPTH, isSoundSubtree, normalizeBlocks } from './block-tree';

const text = (id?: unknown, extra: Record<string, unknown> = {}) => ({ id, component: 'Text', props: {}, styles: {}, ...extra });

describe('normalizeBlocks', () => {
	it('laisse tel quel un arbre sain', () => {
		const blocks = [text('a'), { id: 's', component: 'Section', props: {}, styles: {}, children: [text('b')] }];
		expect(normalizeBlocks(blocks)).toEqual(blocks);
	});

	it('donne un identifiant aux blocs qui n’en ont pas, sans en perdre aucun', () => {
		const blocks = normalizeBlocks([text(), text(''), text(42)]);
		expect(blocks).toHaveLength(3);
		expect(new Set(blocks.map((block) => block.id)).size).toBe(3);
	});

	it('remplace un identifiant en double, y compris entre un parent et son enfant', () => {
		const blocks = normalizeBlocks([text('a'), text('a'), { id: 's', component: 'Section', children: [text('s')] }]);
		const ids = [blocks[0].id, blocks[1].id, blocks[2].id, blocks[2].children![0].id];
		expect(new Set(ids).size).toBe(4);
		expect(ids[0]).toBe('a');
		expect(ids[2]).toBe('s');
	});

	it('complète les propriétés et styles absents', () => {
		expect(normalizeBlocks([{ id: 'a', component: 'Text' }])[0]).toEqual({ id: 'a', component: 'Text', props: {}, styles: {} });
	});

	it.each([
		['pas une liste', { blocks: [] }],
		['bloc qui n’est pas un objet', ['texte']],
		['bloc sans composant', [{ id: 'a' }]],
		['enfants qui ne sont pas une liste', [text('a', { children: 5 })]],
		['propriétés qui ne sont pas un objet', [text('a', { props: 'x' })]]
	])('refuse : %s', (_label, input) => {
		expect(() => normalizeBlocks(input)).toThrow(BlockTreeError);
	});

	it('refuse une imbrication sans fin au lieu de faire tomber le serveur', () => {
		let nested: Record<string, unknown> = text('fond');
		for (let depth = 0; depth < 20_000; depth++) nested = { id: `n${depth}`, component: 'Section', children: [nested] };
		expect(() => normalizeBlocks([nested])).toThrow(BlockTreeError);
		expect(MAX_BLOCK_DEPTH).toBeLessThan(100);
	});
});

describe('isSoundSubtree', () => {
	it('accepte un bloc inséré par l’éditeur', () => {
		expect(isSoundSubtree({ id: 's', component: 'Section', props: {}, styles: {}, children: [text('b')] })).toBe(true);
	});

	it('refuse un identifiant absent ou repris dans le sous-arbre', () => {
		expect(isSoundSubtree(text())).toBe(false);
		expect(isSoundSubtree({ id: 's', component: 'Section', children: [text('s')] })).toBe(false);
		expect(isSoundSubtree({ id: 's', component: 'Section', children: [text('b'), text('b')] })).toBe(false);
	});
});
