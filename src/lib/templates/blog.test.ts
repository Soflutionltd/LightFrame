import { describe, expect, it } from 'vitest';
import type { Block } from '#lib/types/index.js';
import { postDetailTemplate, withRichContent } from './blog';

describe('gabarit d’article', () => {
	it('lie par défaut le corps structuré de l’article', () => {
		const article = postDetailTemplate()[0].children?.[0];
		expect(article?.bindings?.contentDoc).toEqual({ kind: 'field', path: 'item.contentDoc' });
	});

	it('ajoute le corps structuré à un gabarit enregistré avant l’éditeur riche', () => {
		const saved: Block[] = [
			{
				id: 's',
				component: 'Section',
				props: {},
				styles: {},
				children: [
					{
						id: 'a',
						component: 'BlogPost',
						props: {},
						styles: {},
						bindings: { title: { kind: 'field', path: 'item.title' }, content: { kind: 'field', path: 'item.content' } }
					},
					{ id: 't', component: 'Text', props: { content: 'fixe' }, styles: {} }
				]
			}
		];
		const upgraded = withRichContent(saved);
		expect(upgraded[0].children?.[0].bindings?.contentDoc).toEqual({ kind: 'field', path: 'item.contentDoc' });
		expect(upgraded[0].children?.[1]).toBe(saved[0].children?.[1]);
		expect(saved[0].children?.[0].bindings?.contentDoc).toBeUndefined();
	});

	it('laisse tel quel un gabarit déjà à jour', () => {
		const current = postDetailTemplate();
		expect(withRichContent(current)).toEqual(current);
	});
});
