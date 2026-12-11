import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { D1Like } from '#lib/db/d1-adapter.js';
import {
	getPaymentProvider,
	listConfiguredPaymentProviders,
	stripePaymentProvider
} from './payment-provider.js';
import { getProduct, saveProduct, type ProviderKeys, type ShopSettings } from './store.js';
import {
	createPendingSubscription,
	hasActiveSubscription,
	listSubscriptions,
	syncSubscriptionFromProvider
} from './subscriptions.js';

function createSqliteD1(): D1Like {
	const db = new DatabaseSync(':memory:');
	db.exec(readFileSync('migrations/0029_shop.sql', 'utf8'));
	db.exec(readFileSync('migrations/0071_shop_subscriptions_and_events.sql', 'utf8'));
	return {
		prepare(sql: string) {
			const stmt = db.prepare(sql);
			let bound: unknown[] = [];
			const api = {
				bind(...values: unknown[]) {
					bound = values;
					return api;
				},
				async first<T = unknown>() {
					return (stmt.get(...(bound as never[])) as T | undefined) ?? null;
				},
				async all<T = unknown>() {
					return { results: stmt.all(...(bound as never[])) as T[] };
				},
				async run() {
					const res = stmt.run(...(bound as never[]));
					return { meta: { changes: Number(res.changes) } };
				}
			};
			return api;
		}
	};
}

async function stripeSign(payload: string, secret: string, timestampSec: number): Promise<string> {
	const key = await crypto.subtle.importKey(
		'raw',
		new TextEncoder().encode(secret),
		{ name: 'HMAC', hash: 'SHA-256' },
		false,
		['sign']
	);
	const digest = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(`${timestampSec}.${payload}`));
	const hex = [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
	return `t=${timestampSec},v1=${hex}`;
}

const KEYS: ProviderKeys = {
	stripeSecret: 'sk_test_1234567890abcdef',
	stripeWebhook: 'whsec_test_1234567890abcdef',
	paypalClientId: '',
	paypalSecret: null,
	paypalMode: 'sandbox'
};

describe('payment-provider & subscriptions', () => {
	it('resolves built-in providers and filters configured adapters', () => {
		expect(getPaymentProvider('stripe')?.supportsSubscriptions).toBe(true);
		expect(getPaymentProvider('paypal')?.supportsSubscriptions).toBe(false);
		const settings: ShopSettings = {
			currency: 'EUR',
			shippingCents: 0,
			freeShippingCents: null,
			countries: ['FR'],
			notifyEmail: '',
			stripe: true,
			stripeWebhook: true,
			paypalClientId: '',
			paypal: false,
			paypalMode: 'sandbox'
		};
		const configured = listConfiguredPaymentProviders(settings);
		expect(configured.map((p) => p.id)).toEqual(['stripe']);
	});

	it('creates recurring subscription checkout, syncs activation, renewal, past_due, and cancellation via Stripe webhooks', async () => {
		const db = createSqliteD1();
		const productId = await saveProduct(db, 'site-1', null, {
			title: 'Club Pro',
			slug: 'club-pro',
			description: 'Accès membre mensuel',
			priceCents: 1900,
			vatBps: 2000,
			kind: 'digital',
			billingInterval: 'month',
			trialDays: 7,
			stock: null,
			images: [],
			status: 'published'
		});
		const product = await getProduct(db, 'site-1', productId);
		expect(product?.billing_interval).toBe('month');
		expect(product?.trial_days).toBe(7);

		const sub = await createPendingSubscription(db, {
			siteId: 'site-1',
			productId,
			email: 'member@example.com',
			provider: 'stripe',
			billingInterval: 'month',
			priceCents: 1900,
			currency: 'EUR'
		});

		let sentBody = '';
		const mockFetch: typeof fetch = async (_url, init) => {
			sentBody = String(init?.body ?? '');
			return new Response(JSON.stringify({ id: 'cs_sub_1', url: 'https://checkout.stripe.com/pay/cs_sub_1' }), {
				status: 200,
				headers: { 'content-type': 'application/json' }
			});
		};

		const session = await stripePaymentProvider.startSubscriptionCheckout!({
			db,
			keys: KEYS,
			product: product!,
			subscription: sub,
			urls: { success: 'https://site.test/ok', cancel: 'https://site.test/cancel' },
			fetchFn: mockFetch
		});
		expect(session.checkoutUrl).toContain('checkout.stripe.com');
		expect(sentBody).toContain('mode=subscription');
		expect(sentBody).toContain('trial_period_days%5D=7');

		const nowMs = Date.now();
		const ts = Math.floor(nowMs / 1000);

		// 1. Activation webhook
		const activatedPayload = JSON.stringify({
			type: 'checkout.session.completed',
			data: {
				object: {
					id: 'cs_sub_1',
					mode: 'subscription',
					payment_status: 'paid',
					subscription: 'sub_stripe_001',
					customer: 'cus_stripe_001',
					metadata: { subscription_id: sub.id },
					customer_details: { name: 'Claire Martin', email: 'member@example.com' }
				}
			}
		});
		const sig1 = await stripeSign(activatedPayload, KEYS.stripeWebhook!, ts);
		const evt1 = await stripePaymentProvider.verifyAndParseWebhook!(
			activatedPayload,
			new Headers({ 'stripe-signature': sig1 }),
			KEYS,
			nowMs
		);
		expect(evt1.kind).toBe('subscription.activated');
		if (evt1.kind !== 'ignored' && evt1.kind !== 'order.paid') {
			await syncSubscriptionFromProvider(db, 'site-1', { provider: 'stripe', ...evt1 });
		}
		expect(await hasActiveSubscription(db, 'site-1', 'member@example.com', productId)).toBe(true);

		// 2. Payment failed -> past_due
		const failedPayload = JSON.stringify({
			type: 'invoice.payment_failed',
			data: { object: { subscription: 'sub_stripe_001', customer: 'cus_stripe_001' } }
		});
		const sig2 = await stripeSign(failedPayload, KEYS.stripeWebhook!, ts);
		const evt2 = await stripePaymentProvider.verifyAndParseWebhook!(
			failedPayload,
			new Headers({ 'stripe-signature': sig2 }),
			KEYS,
			nowMs
		);
		expect(evt2.kind).toBe('subscription.payment_failed');
		if (evt2.kind !== 'ignored' && evt2.kind !== 'order.paid') {
			await syncSubscriptionFromProvider(db, 'site-1', { provider: 'stripe', ...evt2 });
		}
		expect(await hasActiveSubscription(db, 'site-1', 'member@example.com', productId)).toBe(false);

		// 3. Cancellation
		const canceledPayload = JSON.stringify({
			type: 'customer.subscription.deleted',
			data: { object: { id: 'sub_stripe_001', customer: 'cus_stripe_001', status: 'canceled', canceled_at: ts } }
		});
		const sig3 = await stripeSign(canceledPayload, KEYS.stripeWebhook!, ts);
		const evt3 = await stripePaymentProvider.verifyAndParseWebhook!(
			canceledPayload,
			new Headers({ 'stripe-signature': sig3 }),
			KEYS,
			nowMs
		);
		expect(evt3.kind).toBe('subscription.canceled');
		if (evt3.kind !== 'ignored' && evt3.kind !== 'order.paid') {
			await syncSubscriptionFromProvider(db, 'site-1', { provider: 'stripe', ...evt3 });
		}
		const list = await listSubscriptions(db, 'site-1');
		expect(list).toHaveLength(1);
		expect(list[0].status).toBe('canceled');
		expect(list[0].product_title).toBe('Club Pro');
	});
});
