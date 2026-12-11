/**
 * LIGHTFRAME — Boutique : produits, réglages, commandes et téléchargements (D1).
 */
import type { D1Like } from '#lib/db/d1-adapter.js';
import { decryptSecret, encryptSecret } from '#lib/server/backup/secret.js';
import { isBillingInterval, isCurrency, type BillingInterval, type Currency, type OrderLine, type ProductKind, type PublicProduct } from '#lib/utils/shop.js';

export interface ProductRow {
	id: string;
	site_id: string;
	title: string;
	slug: string;
	description: string;
	price_cents: number;
	vat_bps: number;
	kind: ProductKind;
	billing_interval?: BillingInterval | null;
	trial_days?: number;
	provider_price_refs?: string;
	stock: number | null;
	images: string;
	file_key: string | null;
	file_name: string | null;
	status: 'draft' | 'published';
	sort_order: number;
	created_at: string;
	updated_at: string;
}

export function toPublicProduct(row: ProductRow): PublicProduct {
	const images: unknown = JSON.parse(row.images || '[]');
	return {
		id: row.id,
		slug: row.slug,
		title: row.title,
		description: row.description,
		priceCents: row.price_cents,
		vatBps: row.vat_bps,
		kind: row.kind,
		billingInterval: isBillingInterval(row.billing_interval) ? row.billing_interval : null,
		trialDays: typeof row.trial_days === 'number' && row.trial_days > 0 ? row.trial_days : 0,
		stock: row.stock,
		images: Array.isArray(images) ? images.filter((image): image is string => typeof image === 'string') : []
	};
}

export async function listProducts(db: D1Like, siteId: string, onlyPublished: boolean): Promise<ProductRow[]> {
	const { results } = await db
		.prepare(`SELECT * FROM products WHERE site_id = ?1${onlyPublished ? " AND status = 'published'" : ''} ORDER BY sort_order, created_at DESC LIMIT 500`)
		.bind(siteId)
		.all<ProductRow>();
	return results ?? [];
}

export async function getProduct(db: D1Like, siteId: string, id: string): Promise<ProductRow | null> {
	return db.prepare('SELECT * FROM products WHERE site_id = ?1 AND id = ?2').bind(siteId, id).first<ProductRow>();
}

export async function getProductBySlug(db: D1Like, siteId: string, slug: string, onlyPublished: boolean): Promise<ProductRow | null> {
	return db
		.prepare(`SELECT * FROM products WHERE site_id = ?1 AND slug = ?2${onlyPublished ? " AND status = 'published'" : ''}`)
		.bind(siteId, slug)
		.first<ProductRow>();
}

export interface ProductInput {
	title: string;
	slug: string;
	description: string;
	priceCents: number;
	vatBps: number;
	kind: ProductKind;
	billingInterval?: BillingInterval | null;
	trialDays?: number;
	stock: number | null;
	images: string[];
	status: 'draft' | 'published';
}

export async function saveProduct(db: D1Like, siteId: string, id: string | null, input: ProductInput): Promise<string> {
	const now = new Date().toISOString();
	const images = JSON.stringify(input.images.slice(0, 12));
	const billingInterval = isBillingInterval(input.billingInterval) ? input.billingInterval : null;
	const trialDays = billingInterval && typeof input.trialDays === 'number' && Number.isInteger(input.trialDays)
		? Math.max(0, Math.min(365, input.trialDays))
		: 0;
	if (id) {
		await db
			.prepare(
				`UPDATE products SET title = ?1, slug = ?2, description = ?3, price_cents = ?4, vat_bps = ?5, kind = ?6, stock = ?7, images = ?8, status = ?9, billing_interval = ?10, trial_days = ?11, updated_at = ?12
				 WHERE id = ?13 AND site_id = ?14`
			)
			.bind(input.title, input.slug, input.description, input.priceCents, input.vatBps, input.kind, input.stock, images, input.status, billingInterval, trialDays, now, id, siteId)
			.run();
		return id;
	}
	const created = crypto.randomUUID();
	await db
		.prepare(
			`INSERT INTO products (id, site_id, title, slug, description, price_cents, vat_bps, kind, stock, images, status, billing_interval, trial_days, created_at, updated_at)
			 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?14)`
		)
		.bind(created, siteId, input.title, input.slug, input.description, input.priceCents, input.vatBps, input.kind, input.stock, images, input.status, billingInterval, trialDays, now)
		.run();
	return created;
}

export async function setProductFile(db: D1Like, siteId: string, id: string, key: string | null, name: string | null): Promise<void> {
	await db.prepare('UPDATE products SET file_key = ?1, file_name = ?2, updated_at = ?3 WHERE id = ?4 AND site_id = ?5').bind(key, name, new Date().toISOString(), id, siteId).run();
}

export async function deleteProduct(db: D1Like, siteId: string, id: string): Promise<ProductRow | null> {
	const row = await getProduct(db, siteId, id);
	if (row) await db.prepare('DELETE FROM products WHERE id = ?1 AND site_id = ?2').bind(id, siteId).run();
	return row;
}

// ---- Réglages

export interface ShopSettings {
	currency: Currency;
	shippingCents: number;
	freeShippingCents: number | null;
	countries: string[];
	notifyEmail: string;
	stripe: boolean;
	stripeWebhook: boolean;
	paypalClientId: string;
	paypal: boolean;
	paypalMode: 'sandbox' | 'live';
}

interface SettingsRow {
	currency: string;
	shipping_cents: number;
	free_shipping_cents: number | null;
	countries: string;
	notify_email: string;
	stripe_secret: string | null;
	stripe_webhook: string | null;
	paypal_client_id: string;
	paypal_secret: string | null;
	paypal_mode: 'sandbox' | 'live';
}

const DEFAULT_SETTINGS: ShopSettings = {
	currency: 'EUR',
	shippingCents: 0,
	freeShippingCents: null,
	countries: ['FR'],
	notifyEmail: '',
	stripe: false,
	stripeWebhook: false,
	paypalClientId: '',
	paypal: false,
	paypalMode: 'sandbox'
};

async function settingsRow(db: D1Like, siteId: string): Promise<SettingsRow | null> {
	return db.prepare('SELECT * FROM shop_settings WHERE site_id = ?1').bind(siteId).first<SettingsRow>();
}

/** Réglages lisibles : les clés ne sont jamais renvoyées, seulement leur présence. */
export async function getShopSettings(db: D1Like, siteId: string): Promise<ShopSettings> {
	const row = await settingsRow(db, siteId);
	if (!row) return DEFAULT_SETTINGS;
	const countries: unknown = JSON.parse(row.countries || '[]');
	return {
		currency: isCurrency(row.currency) ? row.currency : 'EUR',
		shippingCents: row.shipping_cents,
		freeShippingCents: row.free_shipping_cents,
		countries: Array.isArray(countries) ? countries.filter((code): code is string => typeof code === 'string') : [],
		notifyEmail: row.notify_email,
		stripe: Boolean(row.stripe_secret),
		stripeWebhook: Boolean(row.stripe_webhook),
		paypalClientId: row.paypal_client_id,
		paypal: Boolean(row.paypal_client_id && row.paypal_secret),
		paypalMode: row.paypal_mode
	};
}

export interface SettingsInput {
	currency: Currency;
	shippingCents: number;
	freeShippingCents: number | null;
	countries: string[];
	notifyEmail: string;
	paypalClientId: string;
	paypalMode: 'sandbox' | 'live';
	/** Clés : vide = celle en place est gardée ; `null` = retirée. */
	stripeSecret: string | null | '';
	stripeWebhook: string | null | '';
	paypalSecret: string | null | '';
}

const PURPOSE = { stripe: 'shop-stripe', webhook: 'shop-stripe-webhook', paypal: 'shop-paypal' } as const;

export async function saveShopSettings(db: D1Like, siteId: string, input: SettingsInput, instanceSecret: string): Promise<void> {
	const current = await settingsRow(db, siteId);
	const keep = async (value: string | null | '', stored: string | null | undefined, purpose: string) =>
		value === null ? null : value === '' ? (stored ?? null) : await encryptSecret(value, instanceSecret, purpose);
	const stripe = await keep(input.stripeSecret, current?.stripe_secret, PURPOSE.stripe);
	const webhook = await keep(input.stripeWebhook, current?.stripe_webhook, PURPOSE.webhook);
	const paypal = await keep(input.paypalSecret, current?.paypal_secret, PURPOSE.paypal);
	await db
		.prepare(
			`INSERT INTO shop_settings (site_id, currency, shipping_cents, free_shipping_cents, countries, notify_email, stripe_secret, stripe_webhook, paypal_client_id, paypal_secret, paypal_mode, updated_at)
			 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12)
			 ON CONFLICT (site_id) DO UPDATE SET currency = excluded.currency, shipping_cents = excluded.shipping_cents,
			   free_shipping_cents = excluded.free_shipping_cents, countries = excluded.countries, notify_email = excluded.notify_email,
			   stripe_secret = excluded.stripe_secret, stripe_webhook = excluded.stripe_webhook, paypal_client_id = excluded.paypal_client_id,
			   paypal_secret = excluded.paypal_secret, paypal_mode = excluded.paypal_mode, updated_at = excluded.updated_at`
		)
		.bind(siteId, input.currency, input.shippingCents, input.freeShippingCents, JSON.stringify(input.countries), input.notifyEmail, stripe, webhook, input.paypalClientId, paypal, input.paypalMode, new Date().toISOString())
		.run();
}

export interface ProviderKeys {
	stripeSecret: string | null;
	stripeWebhook: string | null;
	paypalClientId: string;
	paypalSecret: string | null;
	paypalMode: 'sandbox' | 'live';
}

/** Clés déchiffrées, côté serveur seulement, au moment d'appeler un fournisseur de paiement. */
export async function providerKeys(db: D1Like, siteId: string, instanceSecret: string): Promise<ProviderKeys> {
	const row = await settingsRow(db, siteId);
	const open = async (value: string | null | undefined, purpose: string) => (value ? await decryptSecret(value, instanceSecret, purpose) : null);
	return {
		stripeSecret: await open(row?.stripe_secret, PURPOSE.stripe),
		stripeWebhook: await open(row?.stripe_webhook, PURPOSE.webhook),
		paypalClientId: row?.paypal_client_id ?? '',
		paypalSecret: await open(row?.paypal_secret, PURPOSE.paypal),
		paypalMode: row?.paypal_mode ?? 'sandbox'
	};
}

// ---- Commandes

export interface OrderRow {
	id: string;
	site_id: string;
	number: number;
	access_key: string;
	email: string;
	name: string;
	address: string;
	items: string;
	subtotal_cents: number;
	shipping_cents: number;
	vat_cents: number;
	total_cents: number;
	currency: string;
	provider: 'stripe' | 'paypal';
	provider_ref: string;
	status: 'pending' | 'paid' | 'shipped' | 'cancelled' | 'refunded';
	lang: string;
	created_at: string;
	paid_at: string | null;
	updated_at: string;
}

export const orderLines = (order: Pick<OrderRow, 'items'>): OrderLine[] => JSON.parse(order.items) as OrderLine[];

export async function getOrder(db: D1Like, id: string): Promise<OrderRow | null> {
	return db.prepare('SELECT * FROM orders WHERE id = ?1').bind(id).first<OrderRow>();
}

export async function listOrders(db: D1Like, siteId: string, limit = 200): Promise<OrderRow[]> {
	const { results } = await db.prepare('SELECT * FROM orders WHERE site_id = ?1 ORDER BY created_at DESC LIMIT ?2').bind(siteId, limit).all<OrderRow>();
	return results ?? [];
}

/** Clé d'accès à une commande : 32 caractères aléatoires. */
export function newAccessKey(): string {
	const bytes = crypto.getRandomValues(new Uint8Array(24));
	return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export async function setOrderStatus(db: D1Like, siteId: string, id: string, status: OrderRow['status']): Promise<void> {
	await db.prepare('UPDATE orders SET status = ?1, updated_at = ?2 WHERE id = ?3 AND site_id = ?4').bind(status, new Date().toISOString(), id, siteId).run();
	// Commande annulée ou remboursée : ses liens de téléchargement ne servent plus.
	if (status === 'cancelled' || status === 'refunded') await db.prepare('DELETE FROM order_downloads WHERE order_id = ?1 AND site_id = ?2').bind(id, siteId).run();
}

// ---- Téléchargements

export async function sha256(text: string): Promise<string> {
	const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
	return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

/** Liens de téléchargement des produits numériques d'une commande payée (7 jours, 5 usages). */
export async function createDownloads(db: D1Like, order: OrderRow): Promise<Array<{ productId: string; title: string; token: string }>> {
	const lines = orderLines(order).filter((line) => line.kind === 'digital');
	const links: Array<{ productId: string; title: string; token: string }> = [];
	const expires = new Date(Date.now() + 7 * 24 * 3600_000).toISOString();
	for (const line of lines) {
		const token = newAccessKey() + newAccessKey();
		await db
			.prepare('INSERT INTO order_downloads (id, site_id, order_id, product_id, token_hash, expires_at, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)')
			.bind(crypto.randomUUID(), order.site_id, order.id, line.productId, await sha256(token), expires, new Date().toISOString())
			.run();
		links.push({ productId: line.productId, title: line.title, token });
	}
	return links;
}
