/**
 * LIGHTFRAME — Shop extension metadata manifest (icon-free, SSR/server safe).
 */
import { m } from '#lib/paraglide/messages.js';
import type { ExtensionMeta } from '#lib/extensions/manifest.js';

export const shopManifest: ExtensionMeta<'shop'> = {
	id: 'shop',
	version: '1.1.0',
	updatedAt: '2026-12-10',
	get name() {
		return m.ext_shop_name();
	},
	get description() {
		return m.ext_shop_description();
	},
	components: [],
	templates: [],
	adminPaths: ['/shop']
};
