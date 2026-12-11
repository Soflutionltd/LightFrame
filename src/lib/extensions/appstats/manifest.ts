/**
 * LIGHTFRAME — AppStats extension metadata manifest (icon-free, SSR/server safe).
 */
import { m } from '#lib/paraglide/messages.js';
import type { ExtensionMeta } from '#lib/extensions/manifest.js';

export const appstatsManifest: ExtensionMeta<'appstats'> = {
	id: 'appstats',
	version: '1.0.0',
	updatedAt: '2026-12-10',
	get name() {
		return m.ext_appstats_name();
	},
	get description() {
		return m.ext_appstats_description();
	},
	components: [],
	templates: [],
	adminPaths: ['/app-statistics']
};
