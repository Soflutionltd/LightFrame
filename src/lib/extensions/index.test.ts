import { describe, expect, it } from 'vitest';
import { EXTENSION_IDS, EXTENSIONS, hasExtension, isComponentAvailable, isExtensionId, isTemplateAvailable, parseExtensions } from './index';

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

describe('extension « Statistiques d’application »', () => {
	it('figure au registre, après la galerie et la boutique', () => {
		expect(EXTENSION_IDS).toEqual(['gallery', 'shop', 'appstats']);
		expect(isExtensionId('appstats')).toBe(true);
		expect(EXTENSIONS.map((extension) => extension.id)).toEqual([...EXTENSION_IDS]);
	});

	it('a un nom et une description traduits, sans composant ni modèle de page', () => {
		const definition = EXTENSIONS.find((extension) => extension.id === 'appstats');
		expect(definition?.name).toBe('Statistiques d’application');
		expect(definition?.description).toContain('application mobile');
		expect(definition?.components).toEqual([]);
		expect(definition?.templates).toEqual([]);
	});

	it('est désactivée tant que le site ne l’a pas activée', () => {
		expect(hasExtension(parseExtensions([]), 'appstats')).toBe(false);
		expect(hasExtension(parseExtensions(['gallery', 'shop']), 'appstats')).toBe(false);
		expect(parseExtensions(['appstats', 'gallery'])).toEqual(['gallery', 'appstats']);
	});
});
