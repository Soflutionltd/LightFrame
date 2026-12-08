import { describe, expect, it } from 'vitest';
import { fontOptions, installedFontStack, selectedFontKeys } from './fonts';

describe('selectedFontKeys', () => {
	it('ne renvoie rien pour des polices système', () => {
		expect(selectedFontKeys(undefined)).toEqual([]);
		expect(selectedFontKeys({ heading: 'Georgia, serif', body: 'system-ui, sans-serif' })).toEqual([]);
	});

	it('reconnaît les polices web des titres et du texte', () => {
		expect(
			selectedFontKeys({
				heading: "'Instrument Serif', Georgia, serif",
				body: "'Inter Tight', 'Inter', system-ui, sans-serif"
			})
		).toEqual(['instrument-serif', 'inter-tight']);
	});

	it('ne charge pas deux fois la même police', () => {
		expect(selectedFontKeys({ heading: "'Inter', sans-serif", body: "'Inter', system-ui, sans-serif" })).toEqual(['inter']);
	});

	it('reconnaît une pile saisie à la main, quels que soient les guillemets et la casse', () => {
		expect(selectedFontKeys({ heading: '"playfair display", serif' })).toEqual(['playfair-display']);
	});
});

describe('fontOptions', () => {
	it('ajoute les polices installées avec une police de repli de leur catégorie', () => {
		const options = fontOptions([
			{ family: 'Darker Grotesque', category: 'sans-serif' },
			{ family: 'Lora', category: 'serif' }
		]);
		expect(options.slice(-2)).toEqual([
			{ label: 'Darker Grotesque', value: "'Darker Grotesque', system-ui, sans-serif" },
			{ label: 'Lora', value: "'Lora', Georgia, serif" }
		]);
	});

	it('ne double pas une police déjà proposée', () => {
		expect(fontOptions([{ family: 'Inter', category: 'sans-serif' }])).toEqual(fontOptions(undefined));
	});

	it('reconnaît la pile d’une police installée', () => {
		expect(selectedFontKeys({ heading: installedFontStack({ family: 'Lora', category: 'serif' }) })).toEqual([]);
	});
});
