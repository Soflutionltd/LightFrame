/**
 * LIGHTFRAME — AppStats extension admin manifest (icon, nav, commands, shortcuts).
 */
import { Smartphone } from '#lib/components/icons.js';
import { m } from '#lib/paraglide/messages.js';
import type { ExtensionAdminManifest } from '#lib/extensions/manifest.js';

export const appstatsAdminManifest: ExtensionAdminManifest = {
	icon: Smartphone,
	home: '/app-statistics',
	nav: [
		{
			id: 'appstats',
			get label() {
				return m.ext_appstats_nav();
			},
			icon: Smartphone,
			children: [
				{
					get label() {
						return m.nav_overview();
					},
					path: '/app-statistics',
					active: 'default'
				}
			]
		}
	],
	commands: [
		{
			id: 'nav-appstats',
			get label() {
				return m.ext_appstats_name();
			},
			group: 'Navigation',
			icon: Smartphone,
			keywords: 'application app mobile iphone android statistiques statistics stats usage écrans screens événements events',
			path: '/app-statistics'
		}
	],
	shortcuts: []
};
