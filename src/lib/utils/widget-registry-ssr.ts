/**
 * LIGHTFRAME — Synchronous widget registry for SSR public pages.
 *
 * Kept in a separate module from `widget-registry.ts` so client-only consumers
 * (like the page builder `Canvas.svelte`) can still lazy-load extension widgets
 * via dynamic `import()`, while SSR static pages (`csr = false`) always render
 * active extension blocks synchronously on the server.
 */
import { coreComponents } from '#lib/components/widgets/core-registry.js';
import { extensionWidgetComponentsSync } from '#lib/extensions/widgets-ssr.js';
import type { ExtensionId } from '#lib/extensions/index.js';
import type { WidgetComponentMap } from './widget-registry.js';

export function buildWidgetComponentsSync(active: readonly ExtensionId[]): WidgetComponentMap {
	return {
		...coreComponents,
		...extensionWidgetComponentsSync(active)
	};
}
