import { existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { EXTENSION_IDS } from './index.js';
import {
	extensionExportSections,
	extensionMediaUsageSources,
	extensionPublicCacheTables,
	registeredServerExtensionIds
} from './server.js';
import { changesPublicContent } from '#lib/server/public-cache.js';

describe('extension server hooks & isolation', () => {
	it('registers a server module and isolated module folder for every declared extension', () => {
		expect(registeredServerExtensionIds().sort()).toEqual([...EXTENSION_IDS].sort());
		for (const id of EXTENSION_IDS) {
			expect(existsSync(`src/lib/extensions/${id}/server.ts`), `missing server.ts for ${id}`).toBe(true);
			expect(existsSync(`src/lib/extensions/${id}/admin/layout-guard.ts`), `missing layout-guard.ts for ${id}`).toBe(true);
			expect(existsSync(`src/lib/extensions/${id}/index.ts`), `missing index.ts for ${id}`).toBe(true);
		}
	});

	it('scopes media usage sources to active extensions only', () => {
		const coreKinds = extensionMediaUsageSources([]).map((source) => source.kind);
		expect(coreKinds).not.toContain('artwork');
		expect(coreKinds).not.toContain('product');

		const galleryKinds = extensionMediaUsageSources(['gallery']).map((source) => source.kind);
		expect(galleryKinds).toContain('artwork');
		expect(galleryKinds).not.toContain('product');

		const shopKinds = extensionMediaUsageSources(['shop']).map((source) => source.kind);
		expect(shopKinds).toContain('product');
		expect(shopKinds).not.toContain('artwork');

		const appstatsKinds = extensionMediaUsageSources(['appstats']).map((source) => source.kind);
		expect(appstatsKinds).not.toContain('artwork');
		expect(appstatsKinds).not.toContain('product');
	});

	it('registers gallery and shop tables for public HTML cache invalidation, never app_events', () => {
		const tables = extensionPublicCacheTables();
		expect(tables.has('artworks')).toBe(true);
		expect(tables.has('products')).toBe(true);
		expect(tables.has('shop_settings')).toBe(true);
		expect(tables.has('app_events')).toBe(false);

		expect(changesPublicContent('UPDATE products SET price_cents = ? WHERE id = ?')).toBe(true);
		expect(changesPublicContent('UPDATE shop_settings SET currency = ? WHERE site_id = ?')).toBe(true);
		expect(changesPublicContent('INSERT INTO app_events (site_id) VALUES (?)')).toBe(false);
	});

	it('includes artworks export section only when gallery is active', () => {
		expect(extensionExportSections([])).not.toContain('artworks');
		expect(extensionExportSections(['shop'])).not.toContain('artworks');
		expect(extensionExportSections(['appstats'])).not.toContain('artworks');
		expect(extensionExportSections(['gallery'])).toContain('artworks');
	});
});
