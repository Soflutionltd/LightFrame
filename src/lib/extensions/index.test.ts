import { describe, expect, it } from 'vitest';
import { isComponentAvailable, isTemplateAvailable, parseExtensions } from './index';

describe('parseExtensions', () => {
	it('garde les extensions connues, sans doublon, dans l’ordre du registre', () => {
		expect(parseExtensions(['gallery', 'gallery'])).toEqual(['gallery']);
		expect(parseExtensions(['retiree', 'gallery'])).toEqual(['gallery']);
		expect(parseExtensions([])).toEqual([]);
	});

	it('refuse une valeur qui n’est pas une liste', () => {
		expect(() => parseExtensions('gallery')).toThrow();
		expect(() => parseExtensions(null)).toThrow();
	});
});

describe('disponibilité dans le constructeur', () => {
	it('les composants du cœur sont toujours disponibles', () => {
		expect(isComponentAvailable('Hero', [])).toBe(true);
		expect(isComponentAvailable('InquiryForm', [])).toBe(true);
	});

	it('les composants de la galerie suivent l’extension', () => {
		expect(isComponentAvailable('ArtworkGrid', [])).toBe(false);
		expect(isComponentAvailable('CatalogueArtwork', [])).toBe(false);
		expect(isComponentAvailable('ArtworkGrid', ['gallery'])).toBe(true);
	});

	it('le modèle « Galerie d’art » suit l’extension', () => {
		expect(isTemplateAvailable('gallery', [])).toBe(false);
		expect(isTemplateAvailable('gallery', ['gallery'])).toBe(true);
		expect(isTemplateAvailable('landing', [])).toBe(true);
	});
});
