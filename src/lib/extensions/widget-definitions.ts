/**
 * LIGHTFRAME — Aggregated editor widget definitions contributed by registered extensions.
 */
import type { WidgetDefinition } from '#lib/types/index.js';
import { galleryWidgetDefinitions } from './gallery/widget-definitions.js';

export const extensionWidgetDefinitions: WidgetDefinition[] = [...galleryWidgetDefinitions];
