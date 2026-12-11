/**
 * LIGHTFRAME — Shop extension admin manifest (icon, nav, commands, shortcuts).
 */
import { Plus, ShoppingBag } from '#lib/components/icons.js';
import { m } from '#lib/paraglide/messages.js';
import type { ExtensionAdminManifest } from '#lib/extensions/manifest.js';

export const shopAdminManifest: ExtensionAdminManifest = {
	icon: ShoppingBag,
	home: '/shop/orders',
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
						return m.shop_nav_subscriptions();
					},
					path: '/shop/subscriptions',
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
