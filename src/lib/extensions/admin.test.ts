import { describe, expect, it, vi } from 'vitest';
import { EXTENSION_IDS } from './index';

vi.mock('#lib/components/icons.js', () => ({ Frame: {}, Plus: {}, ShoppingBag: {}, Smartphone: {} }));

const { extensionAdmin, extensionHome, extensionIcon } = await import('./admin');

describe('page d’accueil des extensions', () => {
	it('chaque extension déclare une icône dans son manifeste admin', () => {
		for (const id of EXTENSION_IDS) {
			expect(extensionIcon(id), id).toBeDefined();
		}
	});
	it('la galerie ouvre ses œuvres, la boutique ses commandes', () => {
		expect(extensionHome('gallery')).toBe('/artworks');
		expect(extensionHome('shop')).toBe('/shop/orders');
	});

	it('les statistiques d’application ouvrent leur tableau de bord', () => {
		expect(extensionHome('appstats')).toBe('/app-statistics');
	});

	it('chaque extension du registre a une page d’accueil qui est une de ses pages du menu', () => {
		for (const id of EXTENSION_IDS) {
			const home = extensionHome(id);
			expect(home, id).toMatch(/^\/[a-z]/);
			const paths = extensionAdmin([id]).nav.flatMap((section) => section.children.map((child) => child.path));
			expect(paths, id).toContain(home);
		}
	});
});

describe('apports des extensions à l’admin', () => {
	it('ne rend que ceux des extensions demandées, dans l’ordre donné', () => {
		expect(extensionAdmin([])).toEqual({ nav: [], commands: [], shortcuts: [] });
		expect(extensionAdmin(['gallery']).nav.map((section) => section.id)).toEqual(['artworks']);
		expect(extensionAdmin(['gallery', 'shop']).nav.map((section) => section.id)).toEqual(['artworks', 'shop']);
	});

	it('garde commandes et raccourcis d’une extension, qu’elle soit ou non dans la barre latérale', () => {
		const { commands, shortcuts } = extensionAdmin(['gallery', 'shop']);
		expect(commands.map((command) => command.path)).toEqual(['/artworks', '/artworks/new', '/shop/orders', '/shop/products/new']);
		expect(shortcuts.map((shortcut) => shortcut.path)).toEqual(['/artworks']);
	});

	it('les statistiques d’application apportent une entrée de menu et une commande', () => {
		const { nav, commands, shortcuts } = extensionAdmin(['appstats']);
		expect(nav.map((section) => section.id)).toEqual(['appstats']);
		expect(nav[0].children.map((child) => child.path)).toEqual(['/app-statistics']);
		expect(commands.map((command) => ({ id: command.id, group: command.group, path: command.path }))).toEqual([
			{ id: 'nav-appstats', group: 'Navigation', path: '/app-statistics' }
		]);
		expect(shortcuts).toEqual([]);
	});
});
