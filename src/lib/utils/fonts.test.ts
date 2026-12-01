import { describe, expect, it } from 'vitest';
import { selectedFontKeys } from './fonts';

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
