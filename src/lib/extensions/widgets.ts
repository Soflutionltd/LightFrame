/**
 * LIGHTFRAME — Generic extension widget registry (client-safe, no eager Svelte imports).
 *
 * Core modules (`static-render.ts`, `widget-registry.ts`, `SitePage.svelte`) talk ONLY to this
 * aggregator, never to a specific extension folder under `src/lib/extensions/<id>/`.
 */
import type { Component } from 'svelte';
import { hasExtension, type ExtensionId } from './index.js';
import { GALLERY_STATIC_SAFE_COMPONENTS } from './gallery/static-safe.js';
import { galleryWidgetNeedsArtworks } from './gallery/widget-meta.js';

export type ExtensionWidgetMap = Record<string, Component<Record<string, unknown>>>;

/** Static-safe widget component names contributed by registered extensions. */
export const EXTENSION_STATIC_SAFE_COMPONENTS: ReadonlySet<string> = new Set([
	...GALLERY_STATIC_SAFE_COMPONENTS
]);

/** Server-provided public page context that extension widgets may read during rendering. */
export interface ExtensionRenderContext {
	artworks?: unknown[];
	extensionData?: Record<string, unknown>;
}

/**
 * Extra props injected into an extension widget from the public page context.
 * Returns `null` when the component is a core widget or needs no extension context.
 */
export function extensionWidgetContextProps(
	component: string,
	context: ExtensionRenderContext
): Record<string, unknown> | null {
	if (galleryWidgetNeedsArtworks(component)) {
		return { artworks: context.artworks ?? [] };
	}
	return null;
}

const loaders: Partial<Record<ExtensionId, () => Promise<ExtensionWidgetMap>>> = {
	gallery: () => import('./gallery/widgets.js').then((mod) => mod.galleryComponents)
};

const chunkCache = new Map<ExtensionId, Promise<ExtensionWidgetMap>>();

/** Lazy-loads Svelte widget components for all active extensions. */
export async function loadExtensionWidgetComponents(
	active: readonly ExtensionId[]
): Promise<ExtensionWidgetMap> {
	const out: ExtensionWidgetMap = {};
	for (const id of Object.keys(loaders) as ExtensionId[]) {
		if (!hasExtension(active, id)) continue;
		const loader = loaders[id];
		if (!loader) continue;
		let pending = chunkCache.get(id);
		if (!pending) {
			pending = loader();
			chunkCache.set(id, pending);
		}
		Object.assign(out, await pending);
	}
	return out;
}
