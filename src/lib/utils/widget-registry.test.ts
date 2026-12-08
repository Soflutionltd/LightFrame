import { describe, expect, it, vi } from 'vitest';
import type { Component } from 'svelte';

const { fakeComponent } = vi.hoisted(() => ({
	fakeComponent: ((() => ({})) as unknown) as Component<Record<string, unknown>>
}));

vi.mock('#lib/components/widgets/core-registry.js', () => ({
	coreComponents: {
		Hero: fakeComponent,
		Heading: fakeComponent
	}
}));

vi.mock('#lib/extensions/gallery/widgets.js', () => ({
	galleryComponents: {
		ArtworkGrid: fakeComponent,
		ArtistIndex: fakeComponent,
		CatalogueArtist: fakeComponent
	}
}));

import {
	buildCoreWidgetComponents,
	buildWidgetComponents,
	resolveWidgetComponent
} from './widget-registry.js';
import { buildWidgetComponentsSync } from './widget-registry-ssr.js';

describe('widget-registry', () => {
	it('resolves gallery widgets synchronously for SSR when gallery extension is active', () => {
		const withGallery = buildWidgetComponentsSync(['gallery']);
		expect(resolveWidgetComponent('Hero', withGallery)).toBe(fakeComponent);
		expect(resolveWidgetComponent('ArtworkGrid', withGallery)).toBe(fakeComponent);
		expect(resolveWidgetComponent('ArtistIndex', withGallery)).toBe(fakeComponent);
		expect(resolveWidgetComponent('CatalogueArtist', withGallery)).toBe(fakeComponent);

		const withoutGallery = buildWidgetComponentsSync([]);
		expect(resolveWidgetComponent('Hero', withoutGallery)).toBe(fakeComponent);
		expect(resolveWidgetComponent('ArtworkGrid', withoutGallery)).toBeUndefined();
		expect(resolveWidgetComponent('CatalogueArtist', withoutGallery)).toBeUndefined();
	});

	it('lazy-loads gallery widgets asynchronously only when gallery extension is active', async () => {
		const coreOnly = buildCoreWidgetComponents();
		expect(resolveWidgetComponent('ArtworkGrid', coreOnly)).toBeUndefined();

		const withoutGallery = await buildWidgetComponents([]);
		expect(resolveWidgetComponent('ArtworkGrid', withoutGallery)).toBeUndefined();

		const withGallery = await buildWidgetComponents(['gallery']);
		expect(resolveWidgetComponent('ArtworkGrid', withGallery)).toBe(fakeComponent);
		expect(resolveWidgetComponent('CatalogueArtist', withGallery)).toBe(fakeComponent);
	});
});
