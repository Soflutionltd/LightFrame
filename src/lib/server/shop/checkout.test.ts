import { readdirSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { memoryD1 } from '../../../test/memory-d1';
import { CheckoutError, capturePaypal, createOrder, markPaid, priceCart, renewDownloads, startPaypal, startStripe, stripeForm, useDownload, verifyStripeSignature } from './checkout';
import { getOrder, getShopSettings, providerKeys, saveProduct, saveShopSettings, setOrderStatus, setProductFile, type ShopSettings } from './store';

const SECRET = 'x'.repeat(40);

async function seed() {
	const db = memoryD1(readdirSync('migrations').filter((file) => file.endsWith('.sql')).sort());
	const print = await saveProduct(db, 's1', null, { title: 'Tirage', slug: 'tirage', description: '', priceCents: 12000, vatBps: 2000, kind: 'physical', stock: 3, images: [], status: 'published' });
	const ebook = await saveProduct(db, 's1', null, { title: 'Catalogue PDF', slug: 'catalogue', description: '', priceCents: 1200, vatBps: 550, kind: 'digital', stock: null, images: [], status: 'published' });
	const draft = await saveProduct(db, 's1', null, { title: 'Brouillon', slug: 'brouillon', description: '', priceCents: 100, vatBps: 0, kind: 'physical', stock: null, images: [], status: 'draft' });
	await setProductFile(db, 's1', ebook, 's1/private-abc.pdf', 'catalogue.pdf');
	await saveShopSettings(db, 's1', { currency: 'EUR', shippingCents: 690, freeShippingCents: null, countries: ['FR', 'BE'], notifyEmail: '', paypalClientId: 'client-id-de-test-1234567890', paypalMode: 'sandbox', stripeSecret: 'sk_test_abc123', stripeWebhook: 'whsec_def456', paypalSecret: 'secret-de-test-1234567890' }, SECRET);
	const settings: ShopSettings = await getShopSettings(db, 's1');
	return { db, print, ebook, draft, settings };
}

describe('boutique : commande et paiement', () => {
	it('relit prix et stock en base et refuse ce qui n’est pas en vente', async () => {
		const { db, print, ebook, draft } = await seed();
		const lines = await priceCart(db, 's1', [{ productId: print, qty: 2 }, { productId: ebook, qty: 4 }]);
		expect(lines.map((line) => [line.title, line.qty, line.unitCents])).toEqual([['Tirage', 2, 12000], ['Catalogue PDF', 1, 1200]]);
		await expect(priceCart(db, 's1', [{ productId: print, qty: 4 }])).rejects.toMatchObject({ code: 'stock' });
		await expect(priceCart(db, 's1', [{ productId: draft, qty: 1 }])).rejects.toMatchObject({ code: 'unavailable' });
		await expect(priceCart(db, 's2', [{ productId: print, qty: 1 }])).rejects.toBeInstanceOf(CheckoutError);
	});

	it('garde les clés chiffrées et ne les rend lisibles qu’au serveur', async () => {
		const { db, settings } = await seed();
		expect(settings).toMatchObject({ stripe: true, stripeWebhook: true, paypal: true, countries: ['FR', 'BE'] });
		const stored = JSON.stringify(db.raw.prepare('SELECT * FROM shop_settings').get());
		expect(stored).not.toContain('sk_test_abc123');
		expect((await providerKeys(db, 's1', SECRET)).stripeSecret).toBe('sk_test_abc123');
	});

	it('crée une session Stripe avec les lignes et la livraison', async () => {
		const { db, print, settings } = await seed();
		const order = await createOrder(db, { siteId: 's1', lines: await priceCart(db, 's1', [{ productId: print, qty: 1 }]), settings, email: 'Client@Example.com', provider: 'stripe', lang: 'fr' });
		expect(order).toMatchObject({ number: 1001, email: 'client@example.com', subtotal_cents: 12000, shipping_cents: 690, total_cents: 12690, status: 'pending' });
		const fetchFn = vi.fn(async () => Response.json({ id: 'cs_test_1', url: 'https://checkout.stripe.com/c/pay/cs_test_1' }));
		const url = await startStripe(db, await providerKeys(db, 's1', SECRET), order, settings, { success: 'https://site/order', cancel: 'https://site/cart' }, fetchFn as unknown as typeof fetch);
		expect(url).toBe('https://checkout.stripe.com/c/pay/cs_test_1');
		const [, init] = fetchFn.mock.calls[0] as unknown as [string, RequestInit];
		const body = new URLSearchParams(String(init.body));
		expect(body.get('line_items[0][price_data][unit_amount]')).toBe('12000');
		expect(body.get('line_items[1][price_data][unit_amount]')).toBe('690');
		expect(body.get('metadata[order_id]')).toBe(order.id);
		expect(body.get('shipping_address_collection[allowed_countries][1]')).toBe('BE');
		expect((await getOrder(db, order.id))?.provider_ref).toBe('cs_test_1');
	});

	it('valide un paiement une seule fois, retire le stock et crée les liens de téléchargement', async () => {
		const { db, print, ebook, settings } = await seed();
		const order = await createOrder(db, { siteId: 's1', lines: await priceCart(db, 's1', [{ productId: print, qty: 2 }, { productId: ebook, qty: 1 }]), settings, email: 'a@example.com', provider: 'stripe', lang: 'fr' });
		const paid = await markPaid(db, order.id, { name: 'Marie', address: { city: 'Lyon' } });
		expect(paid?.order.status).toBe('paid');
		expect(paid?.downloads).toHaveLength(1);
		expect(await markPaid(db, order.id, { name: 'Marie', address: {} })).toBeNull();
		expect((db.raw.prepare('SELECT stock FROM products WHERE id = ?').get(print) as { stock: number }).stock).toBe(1);
		const token = paid?.downloads[0].token ?? '';
		expect(await useDownload(db, token)).toEqual({ siteId: 's1', productId: ebook });
		db.raw.prepare('UPDATE order_downloads SET uses = max_uses').run();
		expect(await useDownload(db, token)).toBeNull();
		expect(await useDownload(db, 'faux')).toBeNull();
	});

	it('vérifie la signature des webhooks Stripe', async () => {
		const payload = '{"type":"checkout.session.completed"}';
		const t = Math.floor(Date.now() / 1000);
		const key = await crypto.subtle.importKey('raw', new TextEncoder().encode('whsec_def456'), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
		const sig = [...new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(`${t}.${payload}`)))].map((b) => b.toString(16).padStart(2, '0')).join('');
		expect(await verifyStripeSignature(payload, `t=${t},v1=${sig}`, 'whsec_def456')).toBe(true);
		expect(await verifyStripeSignature(payload, `t=${t},v1=${sig}`, 'whsec_autre')).toBe(false);
		expect(await verifyStripeSignature(`${payload} `, `t=${t},v1=${sig}`, 'whsec_def456')).toBe(false);
		expect(await verifyStripeSignature(payload, `t=${t - 600},v1=${sig}`, 'whsec_def456')).toBe(false);
		expect(await verifyStripeSignature(payload, null, 'whsec_def456')).toBe(false);
	});

	it('crée et capture une commande PayPal', async () => {
		const { db, ebook, settings } = await seed();
		const order = await createOrder(db, { siteId: 's1', lines: await priceCart(db, 's1', [{ productId: ebook, qty: 1 }]), settings, email: 'b@example.com', provider: 'paypal', lang: 'en' });
		const keys = await providerKeys(db, 's1', SECRET);
		const calls: string[] = [];
		const fetchFn = vi.fn(async (input: string | URL, init?: RequestInit) => {
			const url = String(input);
			calls.push(url);
			if (url.endsWith('/v1/oauth2/token')) return Response.json({ access_token: 'tok' });
			if (url.endsWith('/v2/checkout/orders')) {
				const body = JSON.parse(String(init?.body));
				expect(body.purchase_units[0].amount).toMatchObject({ value: '12.00', currency_code: 'EUR' });
				expect(body.payment_source.paypal.experience_context.shipping_preference).toBe('NO_SHIPPING');
				return Response.json({ id: 'PP-1', links: [{ rel: 'payer-action', href: 'https://www.sandbox.paypal.com/checkoutnow?token=PP-1' }] });
			}
			return Response.json({ status: 'COMPLETED', payer: { name: { given_name: 'Ana', surname: 'Lopez' }, email_address: 'ana@example.com' }, purchase_units: [{}] });
		});
		const url = await startPaypal(db, keys, order, { success: 'https://site/return', cancel: 'https://site/cart' }, fetchFn as unknown as typeof fetch);
		expect(url).toContain('token=PP-1');
		expect(calls[0]).toContain('api-m.sandbox.paypal.com');
		expect(await capturePaypal(keys, 'PP-1', fetchFn as unknown as typeof fetch)).toEqual({ name: 'Ana Lopez', email: 'ana@example.com', address: {} });
	});

	it('écrit les paramètres à la manière de Stripe', () => {
		expect(stripeForm({ a: [{ b: 1, c: { d: 'x' } }], e: undefined }).toString()).toBe('a%5B0%5D%5Bb%5D=1&a%5B0%5D%5Bc%5D%5Bd%5D=x');
	});

	it('paie une commande annulée entre-temps, retire les liens au remboursement et les renouvelle sur demande', async () => {
		const { db, ebook, settings } = await seed();
		const order = await createOrder(db, { siteId: 's1', lines: await priceCart(db, 's1', [{ productId: ebook, qty: 1 }]), settings, email: 'c@example.com', provider: 'stripe', lang: 'fr' });
		await setOrderStatus(db, 's1', order.id, 'cancelled');
		const paid = await markPaid(db, order.id, { name: 'C', address: { line1: 'x'.repeat(500) } });
		expect(paid?.order.status).toBe('paid');
		expect(JSON.parse(paid?.order.address ?? '{}').line1).toHaveLength(200);
		const fresh = await getOrder(db, order.id);
		if (!fresh) throw new Error('attendu');
		const renewed = await renewDownloads(db, fresh);
		expect(await useDownload(db, paid?.downloads[0].token ?? '')).toBeNull();
		expect(await useDownload(db, renewed.downloads[0].token)).toMatchObject({ productId: ebook });
		await setOrderStatus(db, 's1', order.id, 'refunded');
		expect(await useDownload(db, renewed.downloads[0].token)).toBeNull();
	});

	it('numérote sans collision deux commandes créées en même temps', async () => {
		const { db, print, settings } = await seed();
		const lines = await priceCart(db, 's1', [{ productId: print, qty: 1 }]);
		const [a, b] = await Promise.all([1, 2].map(() => createOrder(db, { siteId: 's1', lines, settings, email: 'd@example.com', provider: 'stripe', lang: 'fr' })));
		expect(new Set([a.number, b.number]).size).toBe(2);
	});
});
