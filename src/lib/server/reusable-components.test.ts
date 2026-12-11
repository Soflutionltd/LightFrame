import { describe, expect, it } from 'vitest';
import { memoryD1 } from '../../test/memory-d1';
import {
	deleteReusableComponent,
	listReusableComponents,
	listReusableComponentsMap,
	normalizeComponentSlug,
	upsertReusableComponent
} from './reusable-components.js';

describe('reusable-components', () => {
	it('normalizes slugs cleanly', () => {
		expect(normalizeComponentSlug('Bandeau CTA Principal !')).toBe('bandeau-cta-principal');
		expect(normalizeComponentSlug('Équipe & À propos')).toBe('equipe-a-propos');
	});

	it('creates, updates, lists and deletes reusable components in SQLite/D1', async () => {
		const db = memoryD1(['0065_reusable_components.sql']);
		const created = await upsertReusableComponent(db, 'site-1', {
			name: 'Bandeau CTA',
			blocks: [{ id: 'b1', component: 'Heading', props: { text: 'Bonjour', level: 2 }, styles: {} }]
		});
		expect(created.slug).toBe('bandeau-cta');
		expect(created.blocks).toHaveLength(1);

		const updated = await upsertReusableComponent(db, 'site-1', {
			name: 'Bandeau CTA v2',
			slug: 'bandeau-cta',
			blocks: [{ id: 'b1', component: 'Heading', props: { text: 'Mise à jour', level: 2 }, styles: {} }]
		});
		expect(updated.id).toBe(created.id);
		expect(updated.name).toBe('Bandeau CTA v2');

		const list = await listReusableComponents(db, 'site-1');
		expect(list).toHaveLength(1);
		expect(list[0].blocks[0].props.text).toBe('Mise à jour');

		const map = await listReusableComponentsMap(db, 'site-1');
		expect(map['bandeau-cta']).toHaveLength(1);

		await deleteReusableComponent(db, 'site-1', created.id);
		expect(await listReusableComponents(db, 'site-1')).toHaveLength(0);
	});
});
