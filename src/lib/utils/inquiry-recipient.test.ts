import { describe, expect, it } from 'vitest';
import type { Block } from '#lib/types/index.js';
import { findBlockById, parseRecipientEmails, resolveFormRecipients } from './inquiry-recipient.js';

function formBlock(id: string, recipientEmail: string): Block {
	return {
		id,
		component: 'InquiryForm',
		props: { recipientEmail },
		styles: {}
	};
}

describe('inquiry-recipient', () => {
	it('parses, deduplicates, lowercases and caps recipient emails to 3', () => {
		expect(parseRecipientEmails('Presse@Exemple.fr, devis@exemple.fr; presse@exemple.fr, invalid, sav@exemple.fr, fourth@exemple.fr')).toEqual([
			'presse@exemple.fr',
			'devis@exemple.fr',
			'sav@exemple.fr'
		]);
		expect(parseRecipientEmails('not-an-email')).toEqual([]);
		expect(parseRecipientEmails('')).toEqual([]);
	});

	it('finds a nested form block recursively by id', () => {
		const tree: Block[] = [
			{
				id: 'sec-1',
				component: 'Section',
				props: {},
				styles: {},
				children: [formBlock('form-press', 'presse@exemple.fr')]
			}
		];
		expect(findBlockById(tree, 'form-press')?.id).toBe('form-press');
		expect(findBlockById(tree, 'unknown')).toBeNull();
	});

	it('resolves block recipientEmail before falling back to site default', () => {
		const pageTree: Block[] = [formBlock('form-press', 'presse@exemple.fr')];
		const footerTree: Block[] = [formBlock('form-footer', 'sav@exemple.fr')];

		expect(
			resolveFormRecipients({
				blockId: 'form-press',
				blockTrees: [pageTree, footerTree],
				fallbackEmail: 'contact@exemple.fr'
			})
		).toEqual(['presse@exemple.fr']);

		expect(
			resolveFormRecipients({
				blockId: 'form-footer',
				blockTrees: [pageTree, footerTree],
				fallbackEmail: 'contact@exemple.fr'
			})
		).toEqual(['sav@exemple.fr']);

		expect(
			resolveFormRecipients({
				blockId: 'missing-id',
				blockTrees: [pageTree],
				fallbackEmail: 'contact@exemple.fr'
			})
		).toEqual(['contact@exemple.fr']);
	});
});
