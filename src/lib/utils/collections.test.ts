import { describe, expect, it } from 'vitest';
import { collectCollectionSlugs, normalizeCollectionSlug, resolveCollectionItems } from './collections.js';
import type { Block } from '#lib/types/widget.js';

function block(component: string, props: Record<string, unknown> = {}, children?: Block[]): Block {
	return { id: `${component}-${Math.random()}`, component, props, styles: {}, children };
}

describe('collections utils', () => {
	it('normalizes valid collection slugs and rejects unsafe values', () => {
		expect(normalizeCollectionSlug(' Team-Members ')).toBe('team-members');
		expect(normalizeCollectionSlug('a')).toBe('a');
		expect(normalizeCollectionSlug('')).toBe('');
		expect(normalizeCollectionSlug('../etc/passwd')).toBe('');
		expect(normalizeCollectionSlug('has space')).toBe('');
		expect(normalizeCollectionSlug(42)).toBe('');
	});

	it('collects unique collection slugs across nested blocks', () => {
		const tree: Block[] = [
			block('Section', {}, [
				block('CollectionGrid', { collectionSlug: 'products' }),
				block('Container', {}, [
					block('CollectionGrid', { collectionSlug: 'team' }),
					block('CollectionGrid', { collectionSlug: 'PRODUCTS' }),
					block('CollectionGrid', { collectionSlug: 'bad slug!' }),
					block('Heading', { text: 'Hello' })
				])
			])
		];
		expect(collectCollectionSlugs(tree)).toEqual(['products', 'team']);
	});

	it('prefers live collectionData over manual fallback items and respects limit', () => {
		const live = {
			slug: 'team',
			name: 'Team',
			fields: [{ key: 'name', label: 'Name', type: 'text' as const }],
			items: [{ name: 'Alice' }, { name: 'Bob' }, { name: 'Charlie' }]
		};
		expect(resolveCollectionItems(live, [{ name: 'Manual' }], 2)).toEqual([{ name: 'Alice' }, { name: 'Bob' }]);
		expect(resolveCollectionItems(null, [{ name: 'Manual' }], 0)).toEqual([{ name: 'Manual' }]);
		expect(resolveCollectionItems(null, '[{"name":"FromJson"}]', 0)).toEqual([{ name: 'FromJson' }]);
		expect(resolveCollectionItems(null, 'not-json', 0)).toEqual([]);
	});
});
