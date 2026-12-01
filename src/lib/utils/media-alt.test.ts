import { describe, expect, it } from 'vitest';
import type { Block } from '#lib/types/index.js';
import { applyMediaAlt, mediaAltLookup } from './media-alt';

const lookup = mediaAltLookup([
	{ url: 'https://galerie.example/r2/s1/a.jpg', alt_text: 'Toile bleue accrochée au mur blanc' },
	{ url: '/r2/s1/b.jpg', alt_text: '  ' }
]);

const block = (component: string, props: Record<string, unknown>, children?: Block[]): Block =>
	({ id: component, component, props, styles: {}, children }) as Block;

describe('applyMediaAlt', () => {
	it('remplit un alt vide par celui de la médiathèque, adresse relative comprise', () => {
		const [image] = applyMediaAlt([block('Image', { src: '/r2/s1/a.jpg', alt: '' })], lookup);
		expect(image.props.alt).toBe('Toile bleue accrochée au mur blanc');
	});

	it('ne remplace jamais un texte écrit dans le bloc', () => {
		const [image] = applyMediaAlt([block('Image', { src: '/r2/s1/a.jpg', alt: 'Mon texte' })], lookup);
		expect(image.props.alt).toBe('Mon texte');
	});

	it('galerie, bandeau, image et texte, et blocs imbriqués', () => {
		const [section] = applyMediaAlt(
			[
				block('Section', {}, [
					block('Gallery', { images: [{ src: '/r2/s1/a.jpg', alt: '' }, { src: '/r2/s1/b.jpg', alt: '' }] }),
					block('Marquee', { items: [{ image: '/r2/s1/a.jpg' }, 'Texte'] }),
					block('SplitFeature', { image: '/r2/s1/a.jpg', imageAlt: '' })
				])
			],
			lookup
		);
		const [gallery, marquee, split] = section.children ?? [];
		expect((gallery.props.images as Array<{ alt: string }>).map((i) => i.alt)).toEqual([
			'Toile bleue accrochée au mur blanc',
			''
		]);
		expect((marquee.props.items as Array<{ alt?: string } | string>)[0]).toMatchObject({
			alt: 'Toile bleue accrochée au mur blanc'
		});
		expect(split.props.imageAlt).toBe('Toile bleue accrochée au mur blanc');
	});
});
