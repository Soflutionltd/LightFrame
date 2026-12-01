/**
 * LIGHTFRAME — Boutique : commande, paiement Stripe ou PayPal, validation.
 *
 * Le panier du navigateur ne dit que quoi et combien ; prix, titres et stock sont relus ici.
 * La commande est créée « en attente », puis payée chez le fournisseur ; elle n'est validée
 * qu'une fois le paiement confirmé par lui (webhook Stripe signé, capture PayPal), une seule fois.
 * Les appels passent par les API REST des fournisseurs, avec les clés du site.
 */
import type { D1Like } from '#lib/db/d1-adapter.js';
import { publicText } from '#lib/content-i18n/public-text.js';
import { computeTotals, decimalAmount, type CartLine, type OrderLine, type ShippingRule } from '#lib/utils/shop.js';
import { createDownloads, getOrder, newAccessKey, orderLines, sha256, type OrderRow, type ProductRow, type ProviderKeys, type ShopSettings } from './store.js';

export class CheckoutError extends Error {
	constructor(readonly code: 'empty' | 'unavailable' | 'stock' | 'provider' | 'email') {
		super(code);
		this.name = 'CheckoutError';
	}
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

/** Lignes de commande à partir du panier, au prix et au stock du moment. */
export async function priceCart(db: D1Like, siteId: string, cart: CartLine[]): Promise<OrderLine[]> {
	if (cart.length === 0) throw new CheckoutError('empty');
	const marks = cart.map((_, index) => `?${index + 2}`).join(', ');
	const { results } = await db
		.prepare(`SELECT * FROM products WHERE site_id = ?1 AND status = 'published' AND id IN (${marks})`)
		.bind(siteId, ...cart.map((line) => line.productId))
		.all<ProductRow>();
	const products = new Map((results ?? []).map((row) => [row.id, row]));
	return cart.map((line) => {
		const product = products.get(line.productId);
		if (!product) throw new CheckoutError('unavailable');
		if (product.kind === 'digital' && !product.file_key) throw new CheckoutError('unavailable');
		const qty = product.kind === 'digital' ? 1 : line.qty;
		if (product.stock !== null && product.stock < qty) throw new CheckoutError('stock');
		return { productId: product.id, title: product.title, kind: product.kind, unitCents: product.price_cents, vatBps: product.vat_bps, qty };
	});
}

export const shippingRule = (settings: ShopSettings): ShippingRule => ({ shippingCents: settings.shippingCents, freeShippingCents: settings.freeShippingCents });

export async function createOrder(
	db: D1Like,
	input: { siteId: string; lines: OrderLine[]; settings: ShopSettings; email: string; provider: 'stripe' | 'paypal'; lang: string }
): Promise<OrderRow> {
	const email = input.email.trim().toLowerCase();
	if (!EMAIL.test(email) || email.length > 200) throw new CheckoutError('email');
	const totals = computeTotals(input.lines, shippingRule(input.settings));
	const id = crypto.randomUUID();
	const now = new Date().toISOString();
	// Numéro lisible, propre au site ; l'unicité (site, numéro) refuse une collision.
	// Deux commandes simultanées peuvent viser le même numéro : l'unicité refuse la seconde, qui réessaie.
	for (let attempt = 0; ; attempt += 1) {
		const last = await db.prepare('SELECT MAX(number) AS n FROM orders WHERE site_id = ?1').bind(input.siteId).first<{ n: number | null }>();
		try {
			await db
				.prepare(
					`INSERT INTO orders (id, site_id, number, access_key, email, items, subtotal_cents, shipping_cents, vat_cents, total_cents, currency, provider, status, lang, created_at, updated_at)
					 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, 'pending', ?13, ?14, ?14)`
				)
				.bind(id, input.siteId, Number(last?.n ?? 1000) + 1 + attempt, newAccessKey(), email, JSON.stringify(input.lines), totals.subtotalCents, totals.shippingCents, totals.vatCents, totals.totalCents, input.settings.currency, input.provider, input.lang, now)
				.run();
			break;
		} catch (err) {
			if (attempt >= 4 || !String(err).includes('UNIQUE')) throw err;
		}
	}
	const order = await getOrder(db, id);
	if (!order) throw new Error('Commande introuvable après création.');
	return order;
}

async function setProviderRef(db: D1Like, orderId: string, ref: string): Promise<void> {
	await db.prepare('UPDATE orders SET provider_ref = ?1, updated_at = ?2 WHERE id = ?3').bind(ref, new Date().toISOString(), orderId).run();
}

// ---- Stripe

/** Corps `application/x-www-form-urlencoded` à la manière de Stripe (`a[b][0][c]=…`). */
export function stripeForm(value: Record<string, unknown>): URLSearchParams {
	const form = new URLSearchParams();
	const walk = (prefix: string, item: unknown) => {
		if (item === undefined || item === null) return;
		if (Array.isArray(item)) item.forEach((entry, index) => walk(`${prefix}[${index}]`, entry));
		else if (typeof item === 'object') for (const [key, entry] of Object.entries(item)) walk(prefix ? `${prefix}[${key}]` : key, entry);
		else form.append(prefix, String(item));
	};
	walk('', value);
	return form;
}

export async function startStripe(db: D1Like, keys: ProviderKeys, order: OrderRow, settings: ShopSettings, urls: { success: string; cancel: string }, fetchFn = fetch): Promise<string> {
	if (!keys.stripeSecret) throw new CheckoutError('provider');
	const lines = orderLines(order);
	const currency = order.currency.toLowerCase();
	const items: Array<Record<string, unknown>> = lines.map((line) => ({ quantity: line.qty, price_data: { currency, unit_amount: line.unitCents, product_data: { name: line.title.slice(0, 250) } } }));
	if (order.shipping_cents > 0) items.push({ quantity: 1, price_data: { currency, unit_amount: order.shipping_cents, product_data: { name: publicText(order.lang || 'fr', 'shipping') } } });
	const physical = lines.some((line) => line.kind === 'physical');
	const res = await fetchFn('https://api.stripe.com/v1/checkout/sessions', {
		method: 'POST',
		headers: { authorization: `Bearer ${keys.stripeSecret}`, 'content-type': 'application/x-www-form-urlencoded' },
		body: stripeForm({
			mode: 'payment',
			customer_email: order.email,
			client_reference_id: order.id,
			metadata: { order_id: order.id },
			line_items: items,
			success_url: urls.success,
			cancel_url: urls.cancel,
			...(physical && settings.countries.length > 0 ? { shipping_address_collection: { allowed_countries: settings.countries } } : {})
		})
	});
	const body = (await res.json().catch(() => null)) as { id?: string; url?: string; error?: { message?: string } } | null;
	if (!res.ok || !body?.id || !body.url) throw new Error(`Stripe : ${body?.error?.message ?? res.status}`);
	await setProviderRef(db, order.id, body.id);
	return body.url;
}

/** Vérifie la signature d'un webhook Stripe (HMAC-SHA256, 5 minutes de tolérance). */
export async function verifyStripeSignature(payload: string, header: string | null, secret: string, now = Date.now()): Promise<boolean> {
	if (!header) return false;
	const parts = Object.fromEntries(header.split(',').map((part) => part.split('=') as [string, string]));
	const timestamp = Number(parts.t);
	const signatures = header.split(',').filter((part) => part.startsWith('v1=')).map((part) => part.slice(3));
	if (!timestamp || signatures.length === 0 || Math.abs(now / 1000 - timestamp) > 300) return false;
	const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
	const digest = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(`${timestamp}.${payload}`));
	const expected = [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
	return signatures.some((signature) => signature.length === expected.length && timingSafeEqual(signature, expected));
}

function timingSafeEqual(a: string, b: string): boolean {
	let difference = 0;
	for (let index = 0; index < a.length; index += 1) difference |= a.charCodeAt(index) ^ b.charCodeAt(index);
	return difference === 0;
}

// ---- PayPal

const paypalBase = (mode: 'sandbox' | 'live') => (mode === 'live' ? 'https://api-m.paypal.com' : 'https://api-m.sandbox.paypal.com');

async function paypalToken(keys: ProviderKeys, fetchFn: typeof fetch): Promise<string> {
	if (!keys.paypalClientId || !keys.paypalSecret) throw new CheckoutError('provider');
	const res = await fetchFn(`${paypalBase(keys.paypalMode)}/v1/oauth2/token`, {
		method: 'POST',
		headers: { authorization: `Basic ${btoa(`${keys.paypalClientId}:${keys.paypalSecret}`)}`, 'content-type': 'application/x-www-form-urlencoded' },
		body: 'grant_type=client_credentials'
	});
	const body = (await res.json().catch(() => null)) as { access_token?: string } | null;
	if (!res.ok || !body?.access_token) throw new Error(`PayPal : authentification refusée (${res.status})`);
	return body.access_token;
}

export async function startPaypal(db: D1Like, keys: ProviderKeys, order: OrderRow, urls: { success: string; cancel: string }, fetchFn = fetch): Promise<string> {
	const token = await paypalToken(keys, fetchFn);
	const lines = orderLines(order);
	const currency = order.currency;
	const res = await fetchFn(`${paypalBase(keys.paypalMode)}/v2/checkout/orders`, {
		method: 'POST',
		headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json', 'paypal-request-id': order.id },
		body: JSON.stringify({
			intent: 'CAPTURE',
			purchase_units: [
				{
					reference_id: order.id,
					custom_id: order.id,
					amount: {
						currency_code: currency,
						value: decimalAmount(order.total_cents),
						breakdown: { item_total: { currency_code: currency, value: decimalAmount(order.subtotal_cents) }, shipping: { currency_code: currency, value: decimalAmount(order.shipping_cents) } }
					},
					items: lines.map((line) => ({ name: line.title.slice(0, 127), quantity: String(line.qty), unit_amount: { currency_code: currency, value: decimalAmount(line.unitCents) }, category: line.kind === 'digital' ? 'DIGITAL_GOODS' : 'PHYSICAL_GOODS' }))
				}
			],
			payment_source: {
				paypal: {
					experience_context: {
						return_url: urls.success,
						cancel_url: urls.cancel,
						user_action: 'PAY_NOW',
						shipping_preference: lines.some((line) => line.kind === 'physical') ? 'GET_FROM_FILE' : 'NO_SHIPPING'
					}
				}
			}
		})
	});
	const body = (await res.json().catch(() => null)) as { id?: string; links?: Array<{ rel: string; href: string }>; message?: string } | null;
	const approve = body?.links?.find((link) => link.rel === 'payer-action' || link.rel === 'approve')?.href;
	if (!res.ok || !body?.id || !approve) throw new Error(`PayPal : ${body?.message ?? res.status}`);
	await setProviderRef(db, order.id, body.id);
	return approve;
}

export interface PaidDetails {
	name: string;
	email?: string;
	address: Record<string, string>;
}

/** Capture d'une commande PayPal approuvée ; renvoie les coordonnées si le paiement est fait. */
export async function capturePaypal(keys: ProviderKeys, paypalOrderId: string, fetchFn = fetch): Promise<PaidDetails | null> {
	const token = await paypalToken(keys, fetchFn);
	const res = await fetchFn(`${paypalBase(keys.paypalMode)}/v2/checkout/orders/${encodeURIComponent(paypalOrderId)}/capture`, {
		method: 'POST',
		headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json', 'paypal-request-id': `capture-${paypalOrderId}` }
	});
	const body = (await res.json().catch(() => null)) as {
		status?: string;
		payer?: { name?: { given_name?: string; surname?: string }; email_address?: string };
		purchase_units?: Array<{ shipping?: { name?: { full_name?: string }; address?: Record<string, string> } }>;
	} | null;
	if (!res.ok || body?.status !== 'COMPLETED') return null;
	const shipping = body.purchase_units?.[0]?.shipping;
	return {
		name: shipping?.name?.full_name ?? [body.payer?.name?.given_name, body.payer?.name?.surname].filter(Boolean).join(' '),
		email: body.payer?.email_address,
		address: shipping?.address ?? {}
	};
}

// ---- Validation du paiement

export interface PaidOrder {
	order: OrderRow;
	downloads: Array<{ productId: string; title: string; token: string }>;
}

/**
 * Passe une commande en « payée » une seule fois (deux notifications du fournisseur ne la
 * comptent pas deux fois), retire les quantités du stock et crée les liens de téléchargement.
 * Renvoie null si elle l'était déjà.
 */
export async function markPaid(db: D1Like, orderId: string, details: PaidDetails): Promise<PaidOrder | null> {
	const now = new Date().toISOString();
	// Adresse bornée champ par champ : couper le JSON le rendrait illisible.
	const address = Object.fromEntries(Object.entries(details.address).slice(0, 12).map(([key, value]) => [key.slice(0, 40), String(value).slice(0, 200)]));
	// Une commande annulée dans l'administration puis payée chez le fournisseur est payée : le client a été débité.
	const result = await db
		.prepare(`UPDATE orders SET status = 'paid', paid_at = ?1, updated_at = ?1, name = ?2, address = ?3 WHERE id = ?4 AND status IN ('pending', 'cancelled')`)
		.bind(now, details.name.slice(0, 200), JSON.stringify(address), orderId)
		.run();
	const changed = Number((result as { meta?: { changes?: number }; changes?: number | bigint }).meta?.changes ?? (result as { changes?: number | bigint }).changes ?? 0);
	if (changed === 0) return null;
	const order = await getOrder(db, orderId);
	if (!order) return null;
	for (const line of orderLines(order).filter((entry) => entry.kind === 'physical')) {
		await db.prepare('UPDATE products SET stock = MAX(stock - ?1, 0) WHERE id = ?2 AND stock IS NOT NULL').bind(line.qty, line.productId).run();
	}
	return { order, downloads: await createDownloads(db, order) };
}

/**
 * Nouveaux liens de téléchargement pour une commande payée (les anciens sont retirés) : en cas
 * d'e-mail perdu ou de validation interrompue avant leur création.
 */
export async function renewDownloads(db: D1Like, order: OrderRow): Promise<PaidOrder> {
	await db.prepare('DELETE FROM order_downloads WHERE order_id = ?1').bind(order.id).run();
	return { order, downloads: await createDownloads(db, order) };
}

/** Lien de téléchargement valide : non expiré, usages restants ; compte un usage. */
export async function useDownload(db: D1Like, token: string): Promise<{ siteId: string; productId: string } | null> {
	const hash = await sha256(token);
	// Usage compté en une écriture conditionnelle : deux clics simultanés ne dépassent pas le plafond.
	const result = await db
		.prepare('UPDATE order_downloads SET uses = uses + 1 WHERE token_hash = ?1 AND uses < max_uses AND expires_at > ?2')
		.bind(hash, new Date().toISOString())
		.run();
	const changed = Number((result as { meta?: { changes?: number }; changes?: number | bigint }).meta?.changes ?? (result as { changes?: number | bigint }).changes ?? 0);
	if (changed === 0) return null;
	const row = await db.prepare('SELECT site_id, product_id FROM order_downloads WHERE token_hash = ?1').bind(hash).first<{ site_id: string; product_id: string }>();
	return row ? { siteId: row.site_id, productId: row.product_id } : null;
}
