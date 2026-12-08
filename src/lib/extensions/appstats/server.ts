/**
 * LIGHTFRAME — AppStats extension server hooks.
 *
 * Mobile telemetry events (`app_events`) do not reference media library files and
 * never affect public HTML pages (so writes must never invalidate HTML caches).
 */
import type { ExtensionServerModule } from '#lib/extensions/server.js';

export const appstatsServerModule: ExtensionServerModule = {
	mediaUsageSources: () => [],
	publicCacheTables: () => [],
	exportSections: () => [] as const
};
