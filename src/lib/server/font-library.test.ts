import { describe, expect, it } from 'vitest';
import { FontLibraryError, planFontFiles, searchCatalog, type CatalogFont, type FontMetadata } from './font-library';

const font = (overrides: Partial<CatalogFont>): CatalogFont => ({
	id: 'inter',
	family: 'Inter',
	subsets: ['latin', 'latin-ext'],
	weights: [400, 700],
	styles: ['normal'],
	defSubset: 'latin',
	variable: false,
	category: 'sans-serif',
	license: 'OFL-1.1',
	...overrides
});

const RANGES = { latin: 'U+0000-00FF', 'latin-ext': 'U+0100-02BA', vietnamese: 'U+1EA0-1EF9' };
const url = (id: string, name: string) => ({ url: { woff2: `https://cdn.jsdelivr.net/fontsource/fonts/${id}@5.0.0/${name}.woff2` } });

function meta(overrides: Partial<FontMetadata>): FontMetadata {
	const base = font({ id: 'poppins', family: 'Poppins', weights: [400, 700], styles: ['normal', 'italic'] });
	const variants: FontMetadata['variants'] = {};
	for (const weight of overrides.weights ?? base.weights) {
		variants[String(weight)] = {};
		for (const style of overrides.styles ?? base.styles) {
			variants[String(weight)][style] = {
				latin: url('poppins', `latin-${weight}-${style}`),
				'latin-ext': url('poppins', `latin-ext-${weight}-${style}`),
				vietnamese: url('poppins', `vietnamese-${weight}-${style}`)
			};
		}
	}
	return { ...base, subsets: ['latin', 'latin-ext', 'vietnamese'], version: 'v22', npmVersion: '5.0.0', unicodeRange: RANGES, variants, ...overrides };
}

describe('searchCatalog', () => {
	const fonts = [
		font({ id: 'darker-grotesque', family: 'Darker Grotesque' }),
		font({ id: 'grotesk-pro', family: 'Grotesk Pro', category: 'display' }),
		font({ id: 'noto-sans-jp', family: 'Noto Sans JP Grotesque', subsets: ['japanese'] }),
		font({ id: 'paid-grotesque', family: 'Paid Grotesque', license: 'Proprietary' }),
		font({ id: 'crème', family: 'Crème Brûlée', category: 'serif' })
	];

	it('trouve par nom, sans tenir compte des accents ni de la casse', () => {
		expect(searchCatalog(fonts, 'CREME', '').map((result) => result.id)).toEqual(['crème']);
	});

	it('met d’abord les noms qui commencent par la saisie', () => {
		expect(searchCatalog(fonts, 'grot', '').map((result) => result.id)).toEqual(['grotesk-pro', 'darker-grotesque']);
	});

	it('écarte les polices sans alphabet latin ou à licence non libre', () => {
		const ids = searchCatalog(fonts, 'grotesque', '').map((result) => result.id);
		expect(ids).toEqual(['darker-grotesque']);
	});

	it('filtre par catégorie et donne un aperçu latin droit', () => {
		const [result] = searchCatalog(fonts, '', 'display');
		expect(result.id).toBe('grotesk-pro');
		expect(result.previewUrl).toBe('https://cdn.jsdelivr.net/fontsource/fonts/grotesk-pro@latest/latin-400-normal.woff2');
	});
});

describe('planFontFiles', () => {
	it('copie un fichier variable par alphabet latin et par style', () => {
		const files = planFontFiles(meta({ id: 'darker-grotesque', variable: true, styles: ['normal'] }), {
			axes: { wght: { min: '300', max: '900' } }
		});
		expect(files.map((file) => [file.name, file.weight])).toEqual([
			['latin-wght-normal.woff2', '300 900'],
			['latin-ext-wght-normal.woff2', '300 900']
		]);
		expect(files[0].source).toBe('https://cdn.jsdelivr.net/fontsource/fonts/darker-grotesque:vf@5.0.0/latin-wght-normal.woff2');
		expect(files[0].unicodeRange).toBe(RANGES.latin);
	});

	it('copie chaque graisse d’une police fixe, sans les alphabets non latins', () => {
		const files = planFontFiles(meta({}), null);
		expect(files).toHaveLength(8);
		expect(files.every((file) => file.subset !== 'vietnamese')).toBe(true);
		expect(files.map((file) => file.name)).toContain('latin-700-italic.woff2');
	});

	it('se limite à l’alphabet latin quand une police compte trop de fichiers', () => {
		const files = planFontFiles(meta({ weights: [100, 200, 300, 400, 500, 600, 700, 800, 900, 950, 1000] }), null);
		expect(files).toHaveLength(22);
		expect(files.every((file) => file.subset === 'latin')).toBe(true);
	});

	it('refuse une licence non libre', () => {
		expect(() => planFontFiles(meta({ license: 'Proprietary' }), null)).toThrowError(FontLibraryError);
	});

	it('refuse une adresse qui ne vient pas de Fontsource', () => {
		const tampered = meta({});
		tampered.variants['400'].normal.latin = { url: { woff2: 'https://example.com/latin-400-normal.woff2' } };
		expect(() => planFontFiles(tampered, null)).toThrowError(FontLibraryError);
	});
});
