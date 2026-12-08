/**
 * LIGHTFRAME — Gallery extension admin manifest (icon, nav, commands, shortcuts).
 */
import { Frame, Plus } from '#lib/components/icons.js';
import { m } from '#lib/paraglide/messages.js';
import type { ExtensionAdminManifest } from '#lib/extensions/manifest.js';

export const galleryAdminManifest: ExtensionAdminManifest = {
	icon: Frame,
	home: '/artworks',
	nav: [
		{
			id: 'artworks',
			get label() {
				return m.ext_gallery_nav();
			},
			icon: Frame,
			children: [
				{
					get label() {
						return m.ext_gallery_all();
					},
					path: '/artworks',
					active: 'default'
				},
				{
					get label() {
						return m.nav_add_new();
					},
					path: '/artworks/new'
				}
			]
		}
	],
	commands: [
		{
			id: 'nav-artworks',
			get label() {
				return m.ext_gallery_nav();
			},
			group: 'Navigation',
			icon: Frame,
			keywords: 'oeuvres œuvres artworks art gallery galerie artists artistes',
			path: '/artworks'
		},
		{
			id: 'new-artwork',
			get label() {
				return m.ext_gallery_new();
			},
			group: 'Create',
			icon: Plus,
			keywords: 'oeuvre œuvre artwork add ajouter',
			path: '/artworks/new'
		}
	],
	shortcuts: [
		{
			key: 'o',
			get label() {
				return m.ext_gallery_nav();
			},
			path: '/artworks'
		}
	]
};
