/**
 * LIGHTFRAME — Standard Payment Provider interface ("Prise Paiement") & built-in registry.
 *
 * Decouples the Shop core from individual payment gateways so Stripe, PayPal, Mollie, Payplug,
 * or any third-party payment extension can plug into the exact same contract for:
 *  - one-time order checkout,
 *  - recurring subscription checkout (monthly/yearly + free trial),
 *  - customer billing portal sessions,
 *  - refunds,
 *  - signed webhook verification & normalized event parsing.
 */
import type { D1Like } from '#lib/db/d1-adapter.js';
import type { BillingInterval } from '#lib/utils/shop.js';
import {
	CheckoutError,
	startPaypal,
	startStripe,
	stripeForm,
	verifyStripeSignature,
	type PaidDetails
} from './checkout.js';
import type { OrderRow, ProductRow, ProviderKeys, ShopSettings } from './store.js';
import type { SubscriptionRow, SubscriptionStatus } from './subscriptions.js';

export type PaymentProviderId = 'stripe' | 'paypal' | (string & {});

export interface OrderCheckoutContext {
	db: D1Like;
	keys: ProviderKeys;
	order: OrderRow;
	settings: ShopSettings;
	urls: { success: string; cancel: string };
	fetchFn?: typeof fetch;
}

export interface SubscriptionCheckoutContext {
	db: D1Like;
	keys: ProviderKeys;
	product: ProductRow;
	subscription: SubscriptionRow;
	urls: { success: string; cancel: string };
	fetchFn?: typeof fetch;
}

export interface BillingPortalContext {
	keys: ProviderKeys;
	providerCustomerId: string;
	returnUrl: string;
	fetchFn?: typeof fetch;
}

export interface RefundOrderContext {
	keys: ProviderKeys;
	providerRef: string;
	amountCents?: number;
	fetchFn?: typeof fetch;
}

export type NormalizedPaymentEvent =
	| {
			kind: 'order.paid';
			orderId: string;
			providerRef: string;
			details: PaidDetails;
	  }
	| {
			kind: 'subscription.activated' | 'subscription.updated' | 'subscription.renewed' | 'subscription.payment_failed' | 'subscription.canceled';
			subscriptionId?: string;
			providerSubscriptionId: string;
			providerCustomerId?: string;
			customerName?: string;
			email?: string;
			status: SubscriptionStatus;
			currentPeriodStart?: string | null;
			currentPeriodEnd?: string | null;
			cancelAtPeriodEnd?: boolean;
			canceledAt?: string | null;
	  }
	| { kind: 'ignored' };

export interface PaymentProviderAdapter {
	readonly id: PaymentProviderId;
	readonly supportsSubscriptions: boolean;
	readonly supportsBillingPortal: boolean;
	isConfigured(settings: ShopSettings): boolean;
	startOrderCheckout(ctx: OrderCheckoutContext): Promise<string>;
	startSubscriptionCheckout?(ctx: SubscriptionCheckoutContext): Promise<{ checkoutUrl: string; providerSessionId: string }>;
	createBillingPortal?(ctx: BillingPortalContext): Promise<string>;
	refundOrder?(ctx: RefundOrderContext): Promise<{ refundId: string }>;
	verifyAndParseWebhook?(payload: string, headers: Headers, keys: ProviderKeys, nowMs?: number): Promise<NormalizedPaymentEvent>;
}

function unixToIso(sec: unknown): string | null {
	if (typeof sec !== 'number' || !Number.isFinite(sec) || sec <= 0) return null;
	return new Date(sec * 1000).toISOString();
}

function mapStripeSubscriptionStatus(raw: unknown): SubscriptionStatus {
	switch (raw) {
		case 'trialing':
			return 'trialing';
		case 'active':
			return 'active';
		case 'past_due':
		case 'unpaid':
			return 'past_due';
		case 'canceled':
			return 'canceled';
		case 'incomplete_expired':
			return 'expired';
		default:
			return 'incomplete';
	}
}

interface StripeWebhookEvent {
	type?: string;
	data?: {
		object?: Record<string, unknown>;
	};
}

/** Built-in Stripe adapter implementing one-time checkout, subscriptions, billing portal, and webhooks. */
export const stripePaymentProvider: PaymentProviderAdapter = {
	id: 'stripe',
	supportsSubscriptions: true,
	supportsBillingPortal: true,

	isConfigured(settings) {
		return Boolean(settings.stripe && settings.stripeWebhook);
	},

	async startOrderCheckout(ctx) {
		return startStripe(ctx.db, ctx.keys, ctx.order, ctx.settings, ctx.urls, ctx.fetchFn ?? fetch);
	},

	async startSubscriptionCheckout(ctx) {
		if (!ctx.keys.stripeSecret) throw new CheckoutError('provider');
		const fetchFn = ctx.fetchFn ?? fetch;
		const interval: BillingInterval = ctx.subscription.billing_interval;
		const trialDays = Math.max(0, Math.min(365, Math.floor(ctx.product.trial_days ?? 0)));
		const currency = ctx.subscription.currency.toLowerCase();

		const subscriptionData: Record<string, unknown> = {
			metadata: {
				subscription_id: ctx.subscription.id,
				site_id: ctx.subscription.site_id,
				product_id: ctx.product.id
			},
			...(trialDays > 0 ? { trial_period_days: trialDays } : {})
		};

		const res = await fetchFn('https://api.stripe.com/v1/checkout/sessions', {
			method: 'POST',
			headers: {
				authorization: `Bearer ${ctx.keys.stripeSecret}`,
				'content-type': 'application/x-www-form-urlencoded',
				'idempotency-key': `sub-checkout-${ctx.subscription.id}`
			},
			body: stripeForm({
				mode: 'subscription',
				customer_email: ctx.subscription.email,
				client_reference_id: ctx.subscription.id,
				metadata: {
					subscription_id: ctx.subscription.id,
					site_id: ctx.subscription.site_id,
					product_id: ctx.product.id
				},
				subscription_data: subscriptionData,
				line_items: [
					{
						quantity: 1,
						price_data: {
							currency,
							unit_amount: ctx.subscription.price_cents,
							recurring: { interval },
							product_data: { name: ctx.product.title.slice(0, 250) }
						}
					}
				],
				success_url: ctx.urls.success,
				cancel_url: ctx.urls.cancel
			})
		});

		const body = (await res.json().catch(() => null)) as { id?: string; url?: string; error?: { message?: string } } | null;
		if (!res.ok || !body?.id || !body.url) {
			throw new Error(`Stripe subscription checkout: ${body?.error?.message ?? res.status}`);
		}
		return { checkoutUrl: body.url, providerSessionId: body.id };
	},

	async createBillingPortal(ctx) {
		if (!ctx.keys.stripeSecret) throw new CheckoutError('provider');
		if (!ctx.providerCustomerId) throw new Error('Missing Stripe customer id for billing portal.');
		const fetchFn = ctx.fetchFn ?? fetch;
		const res = await fetchFn('https://api.stripe.com/v1/billing_portal/sessions', {
			method: 'POST',
			headers: {
				authorization: `Bearer ${ctx.keys.stripeSecret}`,
				'content-type': 'application/x-www-form-urlencoded'
			},
			body: stripeForm({
				customer: ctx.providerCustomerId,
				return_url: ctx.returnUrl
			})
		});
		const body = (await res.json().catch(() => null)) as { url?: string; error?: { message?: string } } | null;
		if (!res.ok || !body?.url) {
			throw new Error(`Stripe billing portal: ${body?.error?.message ?? res.status}`);
		}
		return body.url;
	},

	async refundOrder(ctx) {
		if (!ctx.keys.stripeSecret) throw new CheckoutError('provider');
		const fetchFn = ctx.fetchFn ?? fetch;
		const res = await fetchFn('https://api.stripe.com/v1/refunds', {
			method: 'POST',
			headers: {
				authorization: `Bearer ${ctx.keys.stripeSecret}`,
				'content-type': 'application/x-www-form-urlencoded',
				'idempotency-key': `refund-${ctx.providerRef}-${ctx.amountCents ?? 'full'}`
			},
			body: stripeForm({
				payment_intent: ctx.providerRef,
				...(ctx.amountCents !== undefined ? { amount: ctx.amountCents } : {})
			})
		});
		const body = (await res.json().catch(() => null)) as { id?: string; error?: { message?: string } } | null;
		if (!res.ok || !body?.id) throw new Error(`Stripe refund: ${body?.error?.message ?? res.status}`);
		return { refundId: body.id };
	},

	async verifyAndParseWebhook(payload, headers, keys, nowMs = Date.now()) {
		if (!keys.stripeWebhook) throw new Error('Stripe webhook secret not configured.');
		const valid = await verifyStripeSignature(payload, headers.get('stripe-signature'), keys.stripeWebhook, nowMs);
		if (!valid) throw new Error('Invalid Stripe webhook signature.');

		const event = JSON.parse(payload) as StripeWebhookEvent;
		const obj = event.data?.object;
		if (!obj || typeof obj !== 'object') return { kind: 'ignored' };

		const metadata = (obj.metadata && typeof obj.metadata === 'object' ? obj.metadata : {}) as Record<string, unknown>;

		// 1. Checkout Session completed (either one-time order or initial subscription)
		if (event.type === 'checkout.session.completed' || event.type === 'checkout.session.async_payment_succeeded') {
			const mode = obj.mode;
			const paymentStatus = obj.payment_status;
			const customerDetails = (obj.customer_details ?? {}) as { name?: string; email?: string; address?: Record<string, string> };

			if (mode === 'subscription') {
				const providerSubId = typeof obj.subscription === 'string' ? obj.subscription : '';
				if (!providerSubId) return { kind: 'ignored' };
				return {
					kind: 'subscription.activated',
					subscriptionId: typeof metadata.subscription_id === 'string' ? metadata.subscription_id : undefined,
					providerSubscriptionId: providerSubId,
					providerCustomerId: typeof obj.customer === 'string' ? obj.customer : undefined,
					customerName: customerDetails.name,
					email: customerDetails.email,
					status: paymentStatus === 'paid' || paymentStatus === 'no_payment_required' ? 'active' : 'trialing'
				};
			}

			if (paymentStatus !== 'paid') return { kind: 'ignored' };
			const orderId = typeof metadata.order_id === 'string' ? metadata.order_id : '';
			const sessionId = typeof obj.id === 'string' ? obj.id : '';
			if (!orderId || !sessionId) return { kind: 'ignored' };

			const collected = (obj.collected_information as { shipping_details?: { name?: string; address?: Record<string, string> } } | undefined)?.shipping_details;
			const legacyShipping = obj.shipping_details as { name?: string; address?: Record<string, string> } | undefined;
			const shipping = collected ?? legacyShipping;

			return {
				kind: 'order.paid',
				orderId,
				providerRef: sessionId,
				details: {
					name: shipping?.name ?? customerDetails.name ?? '',
					email: customerDetails.email,
					address: shipping?.address ?? customerDetails.address ?? {}
				}
			};
		}

		// 2. Recurring invoice paid (renewal)
		if (event.type === 'invoice.paid') {
			const providerSubId = typeof obj.subscription === 'string' ? obj.subscription : '';
			if (!providerSubId) return { kind: 'ignored' };
			const lines = (obj.lines as { data?: Array<{ period?: { start?: number; end?: number } }> } | undefined)?.data;
			const period = lines?.[0]?.period;
			return {
				kind: 'subscription.renewed',
				providerSubscriptionId: providerSubId,
				providerCustomerId: typeof obj.customer === 'string' ? obj.customer : undefined,
				email: typeof obj.customer_email === 'string' ? obj.customer_email : undefined,
				status: 'active',
				currentPeriodStart: unixToIso(period?.start),
				currentPeriodEnd: unixToIso(period?.end)
			};
		}

		// 3. Recurring invoice payment failed
		if (event.type === 'invoice.payment_failed') {
			const providerSubId = typeof obj.subscription === 'string' ? obj.subscription : '';
			if (!providerSubId) return { kind: 'ignored' };
			return {
				kind: 'subscription.payment_failed',
				providerSubscriptionId: providerSubId,
				providerCustomerId: typeof obj.customer === 'string' ? obj.customer : undefined,
				email: typeof obj.customer_email === 'string' ? obj.customer_email : undefined,
				status: 'past_due'
			};
		}

		// 4. Subscription updated or deleted
		if (event.type === 'customer.subscription.updated' || event.type === 'customer.subscription.deleted') {
			const providerSubId = typeof obj.id === 'string' ? obj.id : '';
			if (!providerSubId) return { kind: 'ignored' };
			const status = event.type === 'customer.subscription.deleted' ? 'canceled' : mapStripeSubscriptionStatus(obj.status);
			return {
				kind: event.type === 'customer.subscription.deleted' ? 'subscription.canceled' : 'subscription.updated',
				subscriptionId: typeof metadata.subscription_id === 'string' ? metadata.subscription_id : undefined,
				providerSubscriptionId: providerSubId,
				providerCustomerId: typeof obj.customer === 'string' ? obj.customer : undefined,
				status,
				currentPeriodStart: unixToIso(obj.current_period_start),
				currentPeriodEnd: unixToIso(obj.current_period_end),
				cancelAtPeriodEnd: Boolean(obj.cancel_at_period_end),
				canceledAt: unixToIso(obj.canceled_at)
			};
		}

		return { kind: 'ignored' };
	}
};

/** Built-in PayPal adapter implementing one-time order checkout. */
export const paypalPaymentProvider: PaymentProviderAdapter = {
	id: 'paypal',
	supportsSubscriptions: false,
	supportsBillingPortal: false,

	isConfigured(settings) {
		return Boolean(settings.paypal);
	},

	async startOrderCheckout(ctx) {
		return startPaypal(ctx.db, ctx.keys, ctx.order, ctx.urls, ctx.fetchFn ?? fetch);
	}
};

// ---- Payment provider registry

const providerRegistry = new Map<PaymentProviderId, PaymentProviderAdapter>([
	['stripe', stripePaymentProvider],
	['paypal', paypalPaymentProvider]
]);

/** Registers a payment provider adapter (used by future extensions like Mollie, Payplug, etc.). */
export function registerPaymentProvider(adapter: PaymentProviderAdapter): void {
	providerRegistry.set(adapter.id, adapter);
}

export function getPaymentProvider(id: string): PaymentProviderAdapter | null {
	return providerRegistry.get(id) ?? null;
}

export function listPaymentProviders(): PaymentProviderAdapter[] {
	return [...providerRegistry.values()];
}

export function listConfiguredPaymentProviders(settings: ShopSettings): PaymentProviderAdapter[] {
	return [...providerRegistry.values()].filter((provider) => provider.isConfigured(settings));
}
