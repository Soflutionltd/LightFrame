/**
 * LIGHTFRAME — Synchronous SSR extension widget registry.
 *
 * Kept separate from `widgets.ts` so client-only consumers (page builder `Canvas.svelte`)
 * still lazy-load extension chunks while SSR static public pages resolve them synchronously.
 */
import { hasExtension, type ExtensionId } from './index.js';
import { galleryComponents } from './gallery/widgets.js';
import type { ExtensionWidgetMap } from './widgets.js';

const SSR_WIDGETS_BY_EXTENSION: Partial<Record<ExtensionId, ExtensionWidgetMap>> = {
	gallery: galleryComponents
};

export function extensionWidgetComponentsSync(active: readonly ExtensionId[]): ExtensionWidgetMap {
	const out: ExtensionWidgetMap = {};
	for (const id of Object.keys(SSR_WIDGETS_BY_EXTENSION) as ExtensionId[]) {
		if (!hasExtension(active, id)) continue;
		const widgets = SSR_WIDGETS_BY_EXTENSION[id];
		if (widgets) Object.assign(out, widgets);
	}
	return out;
}
