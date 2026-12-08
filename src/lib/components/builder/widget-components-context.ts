import { getContext, setContext } from 'svelte';
import { coreComponents } from '#lib/components/widgets/core-registry.js';
import type { WidgetComponentMap } from '#lib/utils/widget-registry.js';

const WIDGET_COMPONENTS_KEY = Symbol('lf-widget-components');

export function setWidgetComponentsContext(getter: () => WidgetComponentMap): void {
	setContext(WIDGET_COMPONENTS_KEY, getter);
}

export function widgetComponentsContext(): WidgetComponentMap {
	const getter = getContext<(() => WidgetComponentMap) | undefined>(WIDGET_COMPONENTS_KEY);
	return getter?.() ?? coreComponents;
}