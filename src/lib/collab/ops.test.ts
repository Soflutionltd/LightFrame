import { describe, expect, it } from 'vitest';
import type { Block } from '#lib/types/widget.js';
import {
	applyEdit,
	applyEdits,
	blockLineage,
	compactEdits,
	diffDocs,
	reuseBlocks,
	type EditOp,
	type RoomDoc
} from './ops';

function block(id: string, props: Record<string, unknown> = {}, children?: Block[]): Block {
	return children ? { id, component: 'Section', props, styles: {}, children } : { id, component: 'Text', props, styles: {} };
}

function doc(blocks: Block[], extra: Partial<RoomDoc> = {}): RoomDoc {
	return { blocks, title: 'Accueil', slug: '', seo: {}, is_homepage: true, ...extra };
}

/** Forme comparable : un conteneur vide et un conteneur sans `children` se valent. */
function shape(blocks: Block[]): unknown {
	return blocks.map(({ children, ...rest }) => ({ ...rest, children: shape(children ?? []) }));
}

function ids(blocks: Block[]): string[] {
	return blocks.map((entry) => entry.id);
}

describe('applyEdit', () => {
	const base = doc([block('a', { content: 'un' }), block('s', {}, [block('b'), block('c')])]);

	it('modifie une propriété sans toucher aux autres blocs', () => {
		const next = applyEdit(base, { t: 'set', id: 'b', field: 'props', key: 'content', value: 'deux' });
		expect(next.blocks[1].children?.[0].props).toEqual({ content: 'deux' });
		expect(next.blocks[0]).toBe(base.blocks[0]);
		expect(next.blocks[1].children?.[1]).toBe(base.blocks[1].children?.[1]);
	});

	it('retire une clé quand la valeur est absente', () => {
		const next = applyEdit(base, { t: 'set', id: 'a', field: 'props', key: 'content' });
		expect(next.blocks[0].props).toEqual({});
	});

	it('rend le même document quand rien ne change', () => {
		expect(applyEdit(base, { t: 'set', id: 'a', field: 'props', key: 'content', value: 'un' })).toBe(base);
		expect(applyEdit(base, { t: 'page', field: 'title', value: 'Accueil' })).toBe(base);
		expect(applyEdit(base, { t: 'order', parent: 's', ids: ['b', 'c'] })).toBe(base);
	});

	it('ignore une cible disparue au lieu d’échouer', () => {
		const gone: EditOp[] = [
			{ t: 'set', id: 'x', field: 'props', key: 'content', value: 'v' },
			{ t: 'remove', id: 'x' },
			{ t: 'move', id: 'x', parent: null, index: 0 },
			{ t: 'move', id: 'a', parent: 'x', index: 0 },
			{ t: 'insert', parent: 'x', index: 0, block: block('n') },
			{ t: 'order', parent: 'x', ids: ['a'] }
		];
		for (const edit of gone) expect(applyEdit(base, edit)).toBe(base);
	});

	it('n’insère pas deux fois le même bloc (renvoi après une coupure)', () => {
		const insert: EditOp = { t: 'insert', parent: 's', index: 1, block: block('n') };
		const once = applyEdit(base, insert);
		expect(ids(once.blocks[1].children ?? [])).toEqual(['b', 'n', 'c']);
		expect(applyEdit(once, insert)).toBe(once);
	});

	it('n’insère pas un bloc dont le contenu reprend son identifiant', () => {
		const twin = block('n', {}, [block('n')]);
		expect(applyEdit(base, { t: 'insert', parent: null, index: 0, block: twin })).toBe(base);
	});

	it('refuse de déplacer un bloc dans son propre descendant', () => {
		expect(applyEdit(base, { t: 'move', id: 's', parent: 'b', index: 0 })).toBe(base);
	});

	it('déplace un bloc vers un autre parent, à l’index compté sans lui', () => {
		const next = applyEdit(base, { t: 'move', id: 'a', parent: 's', index: 1 });
		expect(ids(next.blocks)).toEqual(['s']);
		expect(ids(next.blocks[0].children ?? [])).toEqual(['b', 'a', 'c']);
	});

	it('garde derrière son voisin un bloc absent de l’ordre demandé', () => {
		const withNew = applyEdit(base, { t: 'insert', parent: 's', index: 1, block: block('n') });
		const next = applyEdit(withNew, { t: 'order', parent: 's', ids: ['c', 'b'] });
		expect(ids(next.blocks[1].children ?? [])).toEqual(['c', 'b', 'n']);
	});

	it('modifie un champ de la page', () => {
		expect(applyEdit(base, { t: 'page', field: 'title', value: 'Contact' }).title).toBe('Contact');
	});
});

describe('diffDocs', () => {
	function roundTrip(prev: RoomDoc, next: RoomDoc): EditOp[] {
		const edits = diffDocs(prev, next);
		const result = applyEdits(prev, edits);
		expect(shape(result.blocks)).toEqual(shape(next.blocks));
		expect({ ...result, blocks: [] }).toEqual({ ...next, blocks: [] });
		return edits;
	}

	it('ne produit rien pour deux documents identiques', () => {
		const base = doc([block('a', { content: 'un' })]);
		expect(diffDocs(base, structuredClone(base))).toEqual([]);
	});

	it('produit une opération par propriété modifiée', () => {
		const prev = doc([block('a', { content: 'un', level: 'h2' })]);
		const next = doc([block('a', { content: 'deux', level: 'h2' })]);
		expect(roundTrip(prev, next)).toEqual([{ t: 'set', id: 'a', field: 'props', key: 'content', value: 'deux' }]);
	});

	it('retrouve ajout, retrait, déplacement et ordre', () => {
		const prev = doc([block('a'), block('s', {}, [block('b'), block('c')]), block('d')]);
		const next = doc([block('d'), block('s', {}, [block('c'), block('n', { content: 'neuf' }), block('a')])]);
		roundTrip(prev, next);
	});

	it('déplace ce qui survit hors d’un conteneur supprimé', () => {
		const prev = doc([block('s', {}, [block('b', { content: 'gardé' }), block('c')])]);
		const next = doc([block('b', { content: 'gardé' })]);
		roundTrip(prev, next);
	});

	it('enveloppe des blocs existants dans un nouveau conteneur', () => {
		const prev = doc([block('a'), block('b')]);
		const next = doc([block('wrap', {}, [block('a'), block('inner', {}, [block('b')])])]);
		const edits = roundTrip(prev, next);
		expect(edits.filter((edit) => edit.t === 'insert')).toHaveLength(1);
	});

	it('inverse un parent et son enfant', () => {
		const prev = doc([block('p', {}, [block('q', {}, [])])]);
		const next = doc([block('q', {}, [block('p', {}, [])])]);
		roundTrip(prev, next);
	});

	it('suit les champs de la page', () => {
		const prev = doc([]);
		const next = doc([], { title: 'Contact', seo: { title: 'Nous écrire' }, is_homepage: false });
		expect(roundTrip(prev, next).map((edit) => edit.t)).toEqual(['page', 'page', 'page']);
	});

	it('retrouve n’importe quelle transformation d’arbre', () => {
		let seed = 42;
		const random = (max: number) => {
			seed = (seed * 1103515245 + 12345) % 2147483648;
			return seed % max;
		};
		const pool = Array.from({ length: 12 }, (_, index) => `k${index}`);
		const build = (): Block[] => {
			const available = pool.filter(() => random(3) > 0);
			const make = (depth: number): Block[] => {
				const list: Block[] = [];
				while (available.length > 0 && random(3) > 0) {
					const id = available.splice(random(available.length), 1)[0];
					const props = { content: `t${random(3)}` };
					list.push(depth < 3 && random(2) === 0 ? block(id, props, make(depth + 1)) : block(id, props));
				}
				return list;
			};
			return make(0);
		};
		for (let round = 0; round < 300; round++) roundTrip(doc(build()), doc(build()));
	});
});

describe('édition simultanée', () => {
	it('fait converger deux personnes qui modifient des blocs différents', () => {
		const base = doc([block('a', { content: 'un' }), block('b', { content: 'deux' })]);
		const ana = diffDocs(base, doc([block('a', { content: 'Ana' }), block('b', { content: 'deux' })]));
		const noah = diffDocs(base, doc([block('a', { content: 'un' }), block('b', { content: 'Noah' })]));
		const merged = applyEdits(applyEdits(base, ana), noah);
		expect(merged.blocks.map((entry) => entry.props.content)).toEqual(['Ana', 'Noah']);
		expect(applyEdits(applyEdits(base, noah), ana)).toEqual(merged);
	});

	it('garde les deux blocs ajoutés au même endroit', () => {
		const base = doc([block('a')]);
		const ana: EditOp = { t: 'insert', parent: null, index: 1, block: block('x') };
		const noah: EditOp = { t: 'insert', parent: null, index: 1, block: block('y') };
		expect(ids(applyEdits(base, [ana, noah]).blocks)).toEqual(['a', 'y', 'x']);
	});

	it('laisse gagner la dernière valeur sur une même propriété', () => {
		const base = doc([block('a', { content: 'un' })]);
		const merged = applyEdits(base, [
			{ t: 'set', id: 'a', field: 'props', key: 'content', value: 'Ana' },
			{ t: 'set', id: 'a', field: 'props', key: 'content', value: 'Noah' }
		]);
		expect(merged.blocks[0].props.content).toBe('Noah');
	});

	it('ignore la saisie dans un bloc supprimé entre-temps', () => {
		const base = doc([block('a', { content: 'un' }), block('b')]);
		const merged = applyEdits(base, [
			{ t: 'remove', id: 'a' },
			{ t: 'set', id: 'a', field: 'props', key: 'content', value: 'trop tard' }
		]);
		expect(ids(merged.blocks)).toEqual(['b']);
	});
});

describe('compactEdits', () => {
	it('ne garde que la dernière valeur d’une même propriété', () => {
		const typed: EditOp[] = ['a', 'ab', 'abc'].map((value) => ({ t: 'set', id: 'x', field: 'props', key: 'content', value }));
		expect(compactEdits(typed)).toEqual([typed[2]]);
	});

	it('ne regroupe pas par-dessus une opération de structure', () => {
		const first: EditOp = { t: 'set', id: 'x', field: 'props', key: 'content', value: 'a' };
		const remove: EditOp = { t: 'remove', id: 'y' };
		const second: EditOp = { t: 'set', id: 'x', field: 'props', key: 'content', value: 'b' };
		expect(compactEdits([first, remove, second])).toEqual([first, remove, second]);
	});
});

describe('reuseBlocks', () => {
	it('rend les mêmes objets quand rien n’a changé', () => {
		const prev = [block('a', { content: 'un' }), block('s', {}, [block('b')])];
		expect(reuseBlocks(prev, structuredClone(prev))).toBe(prev);
	});

	it('ne remplace que la branche modifiée', () => {
		const prev = [block('a', { content: 'un' }), block('s', {}, [block('b'), block('c')])];
		const next = structuredClone(prev);
		next[1].children![0].props = { content: 'changé' };
		const reused = reuseBlocks(prev, next);
		expect(reused[0]).toBe(prev[0]);
		expect(reused[1]).not.toBe(prev[1]);
		expect(reused[1].children?.[1]).toBe(prev[1].children?.[1]);
		expect(reused[1].children?.[0].props).toEqual({ content: 'changé' });
	});
});

describe('blockLineage', () => {
	it('rend le bloc puis ses ancêtres', () => {
		const blocks = [block('s', {}, [block('t', {}, [block('b')])])];
		expect(blockLineage(blocks, 'b')).toEqual(['b', 't', 's']);
		expect(blockLineage(blocks, 'absent')).toEqual([]);
	});
});
