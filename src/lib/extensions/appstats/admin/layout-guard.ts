/**
 * LIGHTFRAME — Admin routes guard for the appstats extension (404 when inactive).
 */
import type { ExtensionId } from '#lib/extensions/index.js';
import { assertExtension } from '#lib/extensions/guard.js';

export function assertAppStatsExtension(extensions: readonly ExtensionId[]): void {
	assertExtension(extensions, 'appstats');
}
