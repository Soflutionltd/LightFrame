import { describe, expect, it } from 'vitest';
import { resolveActiveExtensionTab, type ExtensionToolbarTab } from './extension-shell.js';

describe('resolveActiveExtensionTab', () => {
	const galleryTabs: ExtensionToolbarTab[] = [
		{ label: 'All artworks', path: '/artworks', active: 'default' },
		{ label: 'Add new', path: '/artworks/new' }
	];

	const shopTabs: ExtensionToolbarTab[] = [
		{ label: 'Orders', path: '/shop/orders', active: 'default' },
		{ label: 'Products', path: '/shop/products', active: 'default' },
		{ label: 'Settings', path: '/shop/settings', active: 'default' }
	];

	it('prefers exact matches over default prefix matches', () => {
		expect(resolveActiveExtensionTab(galleryTabs, '/artworks/new')).toBe('/artworks/new');
		expect(resolveActiveExtensionTab(galleryTabs, '/artworks')).toBe('/artworks');
	});

	it('matches nested routes under a default-active tab', () => {
		expect(resolveActiveExtensionTab(galleryTabs, '/artworks/abc-123')).toBe('/artworks');
		expect(resolveActiveExtensionTab(shopTabs, '/shop/orders/ord-42')).toBe('/shop/orders');
		expect(resolveActiveExtensionTab(shopTabs, '/shop/products/new')).toBe('/shop/products');
	});

	it('returns null when no tab matches', () => {
		expect(resolveActiveExtensionTab(shopTabs, '/pages')).toBeNull();
	});
});
