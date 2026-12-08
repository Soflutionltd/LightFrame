import { describe, expect, it } from 'vitest';
import { applyEdits, type RoomDoc } from '#lib/collab/ops.js';
import type { Block } from '#lib/types/widget.js';
import { MAX_ROOM_EDITS, pageEditSchema, planPageEdits, type PageEdit } from './page-edits';

const text = (id: string, content: string): Block => ({ id, component: 'Text', props: { content }, styles: {} });
const doc = (): RoomDoc => ({
	blocks: [text('a', 'un'), { id: 'box', component: 'Section', props: {}, styles: {}, children: [text('b', 'deux')] }],
	title: 'Accueil',
	slug: '',
	seo: {},
	is_homepage: true
});
const parse = (requests: unknown[]): PageEdit[] => requests.map((request) => pageEditSchema.parse(request));

function run(requests: unknown[]) {
	const planned = planPageEdits(parse(requests), doc().blocks);
	if ('error' in planned) throw new Error(planned.error);
	return { ...planned, result: applyEdits(doc(), planned.edits) };
}
const refusal = (requests: unknown[]) => planPageEdits(parse(requests), doc().blocks);

describe('modifications de blocs par un assistant', () => {
	it('change un réglage sans toucher aux autres, et en retire un avec null', () => {
		const before = doc();
		before.blocks[0].props = { content: 'un', align: 'left' };
		const planned = planPageEdits(parse([{ op: 'update', block_id: 'a', props: { content: 'nouveau', align: null }, styles: { color: '#000' } }]), before.blocks);
		if ('error' in planned) throw new Error(planned.error);
		const after = applyEdits(before, planned.edits);
		expect(after.blocks[0].props).toEqual({ content: 'nouveau' });
		expect(after.blocks[0].styles).toEqual({ color: '#000' });
		expect(planned.touched).toBe('a');
	});

	it('retire la mise en forme d’un paragraphe dont l’assistant réécrit le texte', () => {
		const before = doc();
		before.blocks[0].props = { content: 'un', contentDoc: { type: 'doc', content: [] } };
		const planned = planPageEdits(parse([{ op: 'update', block_id: 'a', props: { content: 'nouveau' } }]), before.blocks);
		if ('error' in planned) throw new Error(planned.error);
		expect(applyEdits(before, planned.edits).blocks[0].props).toEqual({ content: 'nouveau' });
	});

	it('garde la mise en forme quand l’assistant change un autre réglage du paragraphe', () => {
		const before = doc();
		const contentDoc = { type: 'doc', content: [] };
		before.blocks[0].props = { content: 'un', contentDoc };
		const planned = planPageEdits(parse([{ op: 'update', block_id: 'a', props: { align: 'center' } }]), before.blocks);
		if ('error' in planned) throw new Error(planned.error);
		expect(applyEdits(before, planned.edits).blocks[0].props).toEqual({ content: 'un', contentDoc, align: 'center' });
	});

	it('insère un bloc à la fin par défaut et lui donne un identifiant, enfants compris', () => {
		const { result, created } = run([
			{ op: 'insert', block: { component: 'Section', props: {}, styles: {}, children: [{ component: 'Text', props: { content: 'x' }, styles: {} }] } }
		]);
		expect(result.blocks).toHaveLength(3);
		const inserted = result.blocks[2];
		expect(created).toEqual([inserted.id, inserted.children?.[0].id]);
		expect(inserted.children?.[0].id).toBeTruthy();
	});

	it('insère dans un conteneur à la place demandée', () => {
		const { result } = run([{ op: 'insert', parent_id: 'box', index: 0, block: { id: 'c', component: 'Text', props: {}, styles: {} } }]);
		expect(result.blocks[1].children?.map((child) => child.id)).toEqual(['c', 'b']);
	});

	it('déplace puis retire, dans l’ordre demandé', () => {
		const { result } = run([
			{ op: 'move', block_id: 'b', parent_id: null, index: 0 },
			{ op: 'remove', block_id: 'a' }
		]);
		expect(result.blocks.map((block) => block.id)).toEqual(['b', 'box']);
	});

	it('refuse une mise à jour vide, un style qui n’est ni texte ni nombre, un bloc mal formé', () => {
		expect(refusal([{ op: 'update', block_id: 'a' }])).toHaveProperty('error');
		expect(refusal([{ op: 'update', block_id: 'a', styles: { color: { r: 1 } } }])).toHaveProperty('error');
		expect(refusal([{ op: 'insert', block: { props: {} } }])).toHaveProperty('error');
		expect(refusal([{ op: 'insert', block: { id: 'x', component: 'Section', children: [{ id: 'x', component: 'Text' }] } }])).toHaveProperty('error');
	});

	it('refuse un identifiant inconnu au moment où il sert, même créé plus loin ou déjà retiré', () => {
		expect(refusal([{ op: 'update', block_id: 'absent', props: { content: 'x' } }])).toHaveProperty('error');
		expect(refusal([{ op: 'move', block_id: 'a', parent_id: 'absent', index: 0 }])).toHaveProperty('error');
		expect(
			refusal([
				{ op: 'update', block_id: 'neuf', props: { content: 'x' } },
				{ op: 'insert', block: { id: 'neuf', component: 'Text', props: {}, styles: {} } }
			])
		).toHaveProperty('error');
		expect(
			refusal([
				{ op: 'remove', block_id: 'box' },
				{ op: 'update', block_id: 'b', props: { content: 'x' } }
			])
		).toHaveProperty('error');
	});

	it('accepte de modifier un bloc créé plus tôt dans le même appel, enfant compris', () => {
		const { result } = run([
			{ op: 'insert', block: { id: 'neuf', component: 'Section', props: {}, styles: {}, children: [{ id: 'fils', component: 'Text', props: {}, styles: {} }] } },
			{ op: 'update', block_id: 'fils', props: { content: 'ok' } }
		]);
		expect(result.blocks[2].children?.[0].props).toEqual({ content: 'ok' });
	});

	it('refuse un identifiant déjà pris, un bloc déplacé dans lui-même, et un appel trop gros', () => {
		expect(refusal([{ op: 'insert', block: { id: 'a', component: 'Text', props: {}, styles: {} } }])).toHaveProperty('error');
		expect(refusal([{ op: 'move', block_id: 'box', parent_id: 'b', index: 0 }])).toHaveProperty('error');
		const props = Object.fromEntries(Array.from({ length: MAX_ROOM_EDITS + 1 }, (_, index) => [`cle${index}`, index]));
		expect(refusal([{ op: 'update', block_id: 'a', props }])).toHaveProperty('error');
	});

	it('refuse un nom de réglage qui toucherait au prototype', () => {
		expect(refusal([{ op: 'update', block_id: 'a', styles: { constructor: 'x' } }])).toHaveProperty('error');
		expect(refusal([{ op: 'update', block_id: 'a', props: { prototype: 'x' } }])).toHaveProperty('error');
		const smuggled = refusal([JSON.parse('{"op":"update","block_id":"a","props":{"__proto__":{"x":1},"content":"ok"}}')]);
		if ('error' in smuggled) return;
		expect(smuggled.edits.some((edit) => edit.t === 'set' && edit.key === '__proto__')).toBe(false);
	});
});
