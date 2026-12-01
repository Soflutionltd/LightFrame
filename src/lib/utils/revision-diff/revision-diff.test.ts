import { describe, expect, it } from 'vitest';
import type { Block } from '#lib/types/index.js';
import { diffBlocks, diffWords, withContext } from './index';

function block(id: string, props: Record<string, unknown> = {}, children?: Block[]): Block {
	return { id, component: 'Text', props, styles: {}, ...(children ? { children } : {}) };
}

describe('diffWords', () => {
	it('marque seulement les mots remplacés', () => {
		const diff = diffWords('Galerie au-dessus de Calvi', 'Galerie face à Calvi');
		expect(diff.changed).toBe(true);
		const removed = diff.segments.filter((s) => s.change === 'removed').map((s) => s.text).join('');
		const added = diff.segments.filter((s) => s.change === 'added').map((s) => s.text).join('');
		expect(removed).toBe('au-dessus de');
		expect(added).toBe('face à');
		expect(diff.segments[0]).toEqual({ text: 'Galerie ', change: 'same' });
	});

	it('rend les deux textes complets à partir des segments', () => {
		const before = 'Œuvres disponibles à l’achat ou en leasing.';
		const after = 'Œuvres disponibles à l’achat, en leasing ou en location.';
		const diff = diffWords(before, after);
		const join = (keep: string) =>
			diff.segments.filter((s) => s.change === 'same' || s.change === keep).map((s) => s.text).join('');
		expect(join('removed')).toBe(before);
		expect(join('added')).toBe(after);
	});

	it('raccourcit les longs passages inchangés autour des modifications', () => {
		const lead = 'Début de biographie très longue. '.repeat(10);
		const end = ' Suite de la biographie qui continue longtemps.'.repeat(10);
		const diff = diffWords(`${lead}commune proche${end}`, `${lead}ville voisine${end}`);
		const compact = withContext(diff.segments, 20);
		expect(compact[0].text.startsWith('… ')).toBe(true);
		expect(compact[0].text.length).toBeLessThanOrEqual(22);
		expect(compact.at(-1)?.text.endsWith(' …')).toBe(true);
		expect(compact.filter((s) => s.change !== 'same')).toEqual(diff.segments.filter((s) => s.change !== 'same'));
	});

	it('ne signale rien pour deux textes identiques', () => {
		expect(diffWords('même texte', 'même texte')).toEqual({
			changed: false,
			whole: false,
			segments: [{ text: 'même texte', change: 'same' }]
		});
	});
});

describe('diffBlocks', () => {
	it('repère ajouts, suppressions et modifications', () => {
		const before = [block('a', { text: 'Bonjour à tous' }), block('b', { text: 'Ancien' })];
		const after = [block('a', { text: 'Bonjour à toutes' }), block('c', { text: 'Nouveau' })];
		const diff = diffBlocks(before, after);
		expect(diff.counts).toEqual({ added: 1, removed: 1, modified: 1, moved: 0 });
		const modified = diff.changes.find((c) => c.id === 'a');
		expect(modified?.fields[0].key).toBe('props.text');
		expect(modified?.fields[0].text?.changed).toBe(true);
	});

	it('signale un déplacement sans marquer les enfants du bloc déplacé', () => {
		const section = block('s', {}, [block('s1'), block('s2')]);
		const before = [block('a'), section, block('z')];
		const after = [section, block('a'), block('z')];
		const diff = diffBlocks(before, after);
		expect(diff.counts.moved).toBe(1);
		expect(diff.changes.some((c) => c.id === 's1' || c.id === 's2')).toBe(false);
	});

	it('détecte un bloc passé dans une autre section', () => {
		const before = [block('s', {}, [block('x')]), block('t', {}, [])];
		const after = [block('s', {}, []), block('t', {}, [block('x')])];
		const diff = diffBlocks(before, after);
		expect(diff.changes.find((c) => c.id === 'x')?.kind).toBe('moved');
	});

	it('distingue une simple mise en forme HTML', () => {
		const before = [block('a', { content: '<p>Le texte</p>' })];
		const after = [block('a', { content: '<p>Le <strong>texte</strong></p>' })];
		const [change] = diffBlocks(before, after).changes;
		expect(change.fields[0].formatOnly).toBe(true);
		expect(change.fields[0].text).toBeNull();
	});

	it('compare les styles et les variantes mobile', () => {
		const before: Block[] = [{ ...block('a'), styles: { color: '#111' } }];
		const after: Block[] = [
			{ ...block('a'), styles: { color: '#222' }, responsive: { mobile: { styles: { padding: '8px' } } } }
		];
		const [change] = diffBlocks(before, after).changes;
		expect(change.fields.map((f) => f.label)).toEqual(['Style · color', 'Mobile · style padding']);
	});

	it('affiche une valeur CSS en avant / après plutôt que mot à mot', () => {
		const before: Block[] = [{ ...block('a'), styles: { padding: '2rem 1.5rem 7rem' } }];
		const after: Block[] = [{ ...block('a'), styles: { padding: '3rem 1.5rem 8rem' } }];
		const [field] = diffBlocks(before, after).changes[0].fields;
		expect(field.text).toBeNull();
		expect([field.before, field.after]).toEqual(['2rem 1.5rem 7rem', '3rem 1.5rem 8rem']);
	});

	it('dit identique quand rien ne change', () => {
		const blocks = [block('a', { text: 'x' })];
		expect(diffBlocks(blocks, structuredClone(blocks)).identical).toBe(true);
	});
});
