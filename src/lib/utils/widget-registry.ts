/**
 * LIGHTFRAME — Merge core and extension widget Svelte components by active extensions.
 *
 * Extension widgets load via dynamic import() through `src/lib/extensions/widgets.ts`
 * so core modules never import directly from any specific extension folder.
 */
import type { Component } from 'svelte';
import { coreComponents } from '#lib/components/widgets/core-registry.js';
import type { ExtensionId } from '#lib/extensions/index.js';
import { loadExtensionWidgetComponents } from '#lib/extensions/widgets.js';

export type WidgetComponentMap = Record<string, Component<Record<string, unknown>>>;

export async function buildWidgetComponents(active: readonly ExtensionId[]): Promise<WidgetComponentMap> {
	const out: WidgetComponentMap = { ...coreComponents };
	Object.assign(out, await loadExtensionWidgetComponents(active));
	return out;
}

/** Core widgets only; used as the initial map before async extension chunks load. */
export function buildCoreWidgetComponents(): WidgetComponentMap {
	return { ...coreComponents };
}

export function resolveWidgetComponent(
	name: string,
	registry: WidgetComponentMap
): Component<Record<string, unknown>> | undefined {
	const key = Object.keys(registry).find((candidate) => candidate.toLowerCase() === name.toLowerCase());
	return key ? registry[key] : undefined;
}
