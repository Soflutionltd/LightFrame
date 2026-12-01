import { describe, expect, it } from 'vitest';
import type { Block } from '#lib/types/index.js';
import { firstChangedBlockId } from './changed-block.js';

const block = (id: string, text: string, children?: Block[]): Block => ({ id, component: 'Text', props: { text }, styles: {}, ...(children ? { children } : {}) });

describe('firstChangedBlockId', () => {
	it('rend le bloc dont le contenu a changé', () => {
		const before = [block('a', 'un'), block('b', 'deux')];
		expect(firstChangedBlockId(before, [block('a', 'un'), block('b', 'trois')])).toBe('b');
	});

	it('rend le bloc ajouté', () => {
		const before = [block('a', 'un')];
		expect(firstChangedBlockId(before, [block('a', 'un'), block('c', 'neuf')])).toBe('c');
	});

	it('descend dans un conteneur resté le même pour trouver l’enfant modifié', () => {
		const before = [block('box', '', [block('a', 'un'), block('b', 'deux')])];
		const after = [block('box', '', [block('a', 'un'), block('b', 'changé')])];
		expect(firstChangedBlockId(before, after)).toBe('b');
	});

	it('rend le premier dans l’ordre de la page quand plusieurs blocs changent', () => {
		const before = [block('a', 'un'), block('b', 'deux'), block('c', 'trois')];
		expect(firstChangedBlockId(before, [block('a', 'un'), block('b', 'x'), block('c', 'y')])).toBe('b');
	});

	it('ne rend rien quand des blocs sont seulement retirés ou déplacés', () => {
		const before = [block('a', 'un'), block('b', 'deux'), block('c', 'trois')];
		expect(firstChangedBlockId(before, [block('a', 'un'), block('c', 'trois')])).toBeNull();
		expect(firstChangedBlockId(before, [block('c', 'trois'), block('a', 'un'), block('b', 'deux')])).toBeNull();
	});

	it('ne rend rien quand rien ne change', () => {
		const before = [block('a', 'un')];
		expect(firstChangedBlockId(before, [block('a', 'un')])).toBeNull();
	});
});
