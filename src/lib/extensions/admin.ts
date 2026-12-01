/**
 * LIGHTFRAME — Ce que chaque extension ajoute à l'admin : section du menu, commandes ⌘K, raccourcis.
 * Les chemins sont relatifs à la base du site (`/admin` ou `/app/sites/:id`).
 */

import { Frame, Plus, ShoppingBag } from '#lib/components/icons.js';
import { m } from '#lib/paraglide/messages.js';
import type { ExtensionId } from './index.js';

type Icon = typeof Frame;

export interface ExtensionNavChild {
	label: string;
	path: string;
	active?: 'default' | 'exact';
}

export interface ExtensionNavSection {
	id: string;
	label: string;
	icon: Icon;
	children: ExtensionNavChild[];
}

export interface ExtensionCommand {
	id: string;
	label: string;
	group: 'Navigation' | 'Create';
	icon: Icon;
	keywords?: string;
	path: string;
}

export interface ExtensionShortcut {
	key: string;
	label: string;
	path: string;
}

export interface ExtensionAdmin {
	nav: ExtensionNavSection[];
	commands: ExtensionCommand[];
	shortcuts: ExtensionShortcut[];
}

const EXTENSION_ADMIN: Record<ExtensionId, ExtensionAdmin> = {
	get shop() {
		return SHOP_ADMIN;
	},
	gallery: {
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
	}
};

const SHOP_ADMIN: ExtensionAdmin = {
	nav: [
		{
			id: 'shop',
			get label() {
				return m.ext_shop_nav();
			},
			icon: ShoppingBag,
			children: [
				{
					get label() {
						return m.shop_nav_orders();
					},
					path: '/shop/orders',
					active: 'default'
				},
				{
					get label() {
						return m.shop_nav_products();
					},
					path: '/shop/products',
					active: 'default'
				},
				{
					get label() {
						return m.shop_nav_settings();
					},
					path: '/shop/settings',
					active: 'default'
				}
			]
		}
	],
	commands: [
		{
			id: 'nav-shop-orders',
			get label() {
				return m.shop_nav_orders();
			},
			group: 'Navigation',
			icon: ShoppingBag,
			keywords: 'boutique shop commandes orders ventes sales',
			path: '/shop/orders'
		},
		{
			id: 'new-product',
			get label() {
				return m.shop_new_product();
			},
			group: 'Create',
			icon: Plus,
			keywords: 'produit product ajouter add boutique shop',
			path: '/shop/products/new'
		}
	],
	shortcuts: []
};

/** Apports des extensions actives, dans l'ordre du registre. */
export function extensionAdmin(active: readonly ExtensionId[]): ExtensionAdmin {
	const parts = active.map((id) => EXTENSION_ADMIN[id]);
	return {
		nav: parts.flatMap((part) => part.nav),
		commands: parts.flatMap((part) => part.commands),
		shortcuts: parts.flatMap((part) => part.shortcuts)
	};
}
