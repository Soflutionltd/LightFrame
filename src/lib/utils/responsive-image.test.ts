import { describe, expect, it } from 'vitest';
import {
	collectImageUrls,
	imageLookup,
	manifestFor,
	parseImageMeta,
	responsiveAttributes,
	variantKey,
	variantWidthsFor
} from './responsive-image';

describe('variantWidthsFor', () => {
	it('ne propose que des largeurs nettement plus étroites que l’original', () => {
		expect(variantWidthsFor(2560)).toEqual([400, 800, 1200, 1600]);
		expect(variantWidthsFor(1800)).toEqual([400, 800, 1200]);
		expect(variantWidthsFor(1000)).toEqual([400, 800]);
		expect(variantWidthsFor(450)).toEqual([]);
	});
});

describe('variantKey', () => {
	it('garde le dossier et l’identifiant, change la largeur et le format', () => {
		expect(variantKey('site/abc.webp', 480, 'k3', 'avif')).toBe('site/abc.w480.k3.avif');
		expect(variantKey('site/a.b/abc', 960, 'k3', 'webp')).toBe('site/a.b/abc.w960.k3.webp');
	});
});

describe('parseImageMeta', () => {
	it('lit le texte JSON stocké et trie les tailles', () => {
		const meta = parseImageMeta('{"width":1800,"height":1200}', '[{"width":960,"url":"/r2/a.w960.avif"},{"width":480,"url":"/r2/a.w480.avif"}]');
		expect(meta).toEqual({
			width: 1800,
			height: 1200,
			variants: [
				{ width: 480, url: '/r2/a.w480.avif' },
				{ width: 960, url: '/r2/a.w960.avif' }
			]
		});
	});

	it('garde le numéro de l’échelle quand il est noté', () => {
		expect(parseImageMeta('{"width":10,"height":20,"ladder":2}', '[]')).toEqual({ width: 10, height: 20, variants: [], ladder: 2 });
		expect(parseImageMeta('{"width":10,"height":20}', '[]')?.ladder).toBeUndefined();
	});

	it('refuse des dimensions absentes ou fausses, ignore des tailles mal formées', () => {
		expect(parseImageMeta(null, null)).toBeNull();
		expect(parseImageMeta('{"width":0,"height":10}', null)).toBeNull();
		expect(parseImageMeta('pas du json', null)).toBeNull();
		expect(parseImageMeta({ width: 10, height: 20 }, '[{"width":"x","url":"/a"},{"width":5}]')).toEqual({ width: 10, height: 20, variants: [] });
	});
});

describe('responsiveAttributes', () => {
	const meta = { width: 1800, height: 1200, variants: [{ width: 480, url: '/r2/a.w480.avif' }] };

	it('ne pose rien sur une image inconnue', () => {
		expect(responsiveAttributes('/r2/x.webp', undefined, '100vw')).toEqual({});
	});

	it('pose les dimensions seules quand il n’y a pas de taille réduite', () => {
		expect(responsiveAttributes('/r2/a.webp', { ...meta, variants: [] }, '100vw')).toEqual({ width: 1800, height: 1200 });
	});

	it('liste les tailles réduites puis l’original', () => {
		expect(responsiveAttributes('/r2/a.webp', meta, '50vw')).toEqual({
			width: 1800,
			height: 1200,
			srcset: '/r2/a.w480.avif 480w, /r2/a.webp 1800w',
			sizes: '50vw'
		});
	});
});

describe('manifestFor', () => {
	const lookup = imageLookup([{ url: '/r2/s/a.webp', meta: { width: 10, height: 20, variants: [] } }]);

	it('trouve les images où qu’elles soient dans les données', () => {
		const data = { page: { blocks: [{ props: { src: '/r2/s/a.webp' } }, { props: { images: [{ src: 'https://site.test/r2/s/a.webp' }] } }] }, title: 'a.webp sans chemin' };
		expect([...collectImageUrls(data)].sort()).toEqual(['/r2/s/a.webp', 'https://site.test/r2/s/a.webp']);
		expect(Object.keys(manifestFor(data, lookup)).sort()).toEqual(['/r2/s/a.webp', 'https://site.test/r2/s/a.webp']);
	});
});
