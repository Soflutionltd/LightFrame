/**
 * LIGHTFRAME — AppStats extension entrypoint.
 */
export { appstatsServerModule } from './server.js';
export { assertAppStatsExtension } from './admin/layout-guard.js';
export { APP_EVENTS_SCOPE } from '#lib/types/appstats.js';
export { APP_COLLECT_PATH } from '#lib/server/appstats/dashboard.js';
