import { describe, expect, it } from 'vitest';
import {
	hiddenSidebarExtensions,
	isLinkedScreenInSidebar,
	sidebarExtensions,
	sidebarLinkedScreens,
	withExtensionSidebar,
	withLinkedScreenSidebar
} from './sidebar';

const catalogue = { label: 'Catalogue', path: '/admin/catalogue' };
const stocks = { label: 'Stocks', path: '/admin/stocks', sidebar: false as const };

describe('extensions dans la barre latérale', () => {
	it('montre par défaut toutes les extensions actives', () => {
		expect(sidebarExtensions(['gallery', 'shop'], [])).toEqual(['gallery', 'shop']);
		expect(hiddenSidebarExtensions(['gallery', 'shop'], [])).toEqual([]);
	});

	it('retire les extensions masquées, qui restent actives', () => {
		expect(sidebarExtensions(['gallery', 'shop'], ['shop'])).toEqual(['gallery']);
		expect(hiddenSidebarExtensions(['gallery', 'shop'], ['shop'])).toEqual(['shop']);
		expect(sidebarExtensions(['gallery', 'shop'], ['gallery', 'shop'])).toEqual([]);
	});

	it('ignore le réglage d’une extension inactive', () => {
		expect(sidebarExtensions(['gallery'], ['shop'])).toEqual(['gallery']);
		expect(hiddenSidebarExtensions(['gallery'], ['shop'])).toEqual([]);
	});

	it('masque puis réaffiche une extension, sans doublon', () => {
		expect(withExtensionSidebar([], 'shop', false)).toEqual(['shop']);
		expect(withExtensionSidebar(['shop'], 'shop', false)).toEqual(['shop']);
		expect(withExtensionSidebar(['gallery', 'shop'], 'shop', true)).toEqual(['gallery']);
		expect(withExtensionSidebar([], 'shop', true)).toEqual([]);
	});
});

describe('écrans reliés dans la barre latérale', () => {
	it('montre par défaut un écran relié, sauf réglage contraire', () => {
		expect(isLinkedScreenInSidebar(catalogue)).toBe(true);
		expect(isLinkedScreenInSidebar(stocks)).toBe(false);
		expect(sidebarLinkedScreens([catalogue, stocks])).toEqual([catalogue]);
	});

	it('masque un écran sans toucher aux autres', () => {
		expect(withLinkedScreenSidebar([catalogue, stocks], '/admin/catalogue', false)).toEqual([
			{ label: 'Catalogue', path: '/admin/catalogue', sidebar: false },
			stocks
		]);
	});

	it('réaffiche un écran en lui rendant sa forme d’origine', () => {
		expect(withLinkedScreenSidebar([catalogue, stocks], '/admin/stocks', true)).toEqual([
			catalogue,
			{ label: 'Stocks', path: '/admin/stocks' }
		]);
	});

	it('rend null pour un chemin absent de la liste', () => {
		expect(withLinkedScreenSidebar([catalogue], '/admin/absent', false)).toBeNull();
	});
});
