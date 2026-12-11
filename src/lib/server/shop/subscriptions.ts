/**
 * LIGHTFRAME — Shop subscriptions storage & synchronization (D1).
 *
 * Tracks recurring subscriptions purchased through any payment provider connected to the
 * standard PaymentProviderAdapter interface. Provider webhooks keep the status, billing period,
 * and cancellation state in sync idempotently.
 */
import type { D1Like } from '#lib/db/d1-adapter.js';
import type { BillingInterval } from '#lib/utils/shop.js';
import { newAccessKey } from './store.js';

export type SubscriptionStatus =
	| 'incomplete'
	| 'trialing'
	| 'active'
	| 'past_due'
	| 'canceled'
	| 'expired';

export interface SubscriptionRow {
	id: string;
	site_id: string;
	product_id: string;
	email: string;
	customer_name: string;
	provider: string;
	provider_customer_id: string;
	provider_subscription_id: string;
	status: SubscriptionStatus;
	billing_interval: BillingInterval;
	price_cents: number;
	currency: string;
	current_period_start: string | null;
	current_period_end: string | null;
	cancel_at_period_end: number;
	canceled_at: string | null;
	access_key: string;
	metadata: string;
	created_at: string;
	updated_at: string;
}

export interface SubscriptionWithProduct extends SubscriptionRow {
	product_title: string | null;
}

export async function listSubscriptions(
	db: D1Like,
	siteId: string,
	options: { status?: SubscriptionStatus; limit?: number } = {}
): Promise<SubscriptionWithProduct[]> {
	const limit = Math.max(1, Math.min(200, Math.floor(options.limit ?? 100)));
	const sql = options.status
		? `SELECT s.*, p.title AS product_title
		   FROM shop_subscriptions s
		   LEFT JOIN products p ON p.id = s.product_id AND p.site_id = s.site_id
		   WHERE s.site_id = ?1 AND s.status = ?2
		   ORDER BY s.created_at DESC LIMIT ?3`
		: `SELECT s.*, p.title AS product_title
		   FROM shop_subscriptions s
		   LEFT JOIN products p ON p.id = s.product_id AND p.site_id = s.site_id
		   WHERE s.site_id = ?1
		   ORDER BY s.created_at DESC LIMIT ?2`;
	const stmt = options.status
		? db.prepare(sql).bind(siteId, options.status, limit)
		: db.prepare(sql).bind(siteId, limit);
	const { results } = await stmt.all<SubscriptionWithProduct>();
	return results ?? [];
}

export async function getSubscription(db: D1Like, siteId: string, id: string): Promise<SubscriptionRow | null> {
	return db
		.prepare('SELECT * FROM shop_subscriptions WHERE site_id = ?1 AND id = ?2')
		.bind(siteId, id)
		.first<SubscriptionRow>();
}

export async function getSubscriptionByProviderId(
	db: D1Like,
	siteId: string,
	provider: string,
	providerSubscriptionId: string
): Promise<SubscriptionRow | null> {
	if (!providerSubscriptionId) return null;
	return db
		.prepare(
			'SELECT * FROM shop_subscriptions WHERE site_id = ?1 AND provider = ?2 AND provider_subscription_id = ?3'
		)
		.bind(siteId, provider, providerSubscriptionId)
		.first<SubscriptionRow>();
}

export async function getSubscriptionByAccessKey(
	db: D1Like,
	siteId: string,
	id: string,
	accessKey: string
): Promise<SubscriptionRow | null> {
	if (!id || !accessKey) return null;
	return db
		.prepare('SELECT * FROM shop_subscriptions WHERE site_id = ?1 AND id = ?2 AND access_key = ?3')
		.bind(siteId, id, accessKey)
		.first<SubscriptionRow>();
}

/** Fast check used by Membership / Gated Content extensions to verify active recurring access. */
export async function hasActiveSubscription(
	db: D1Like,
	siteId: string,
	email: string,
	productId?: string
): Promise<boolean> {
	const normalized = email.trim().toLowerCase();
	if (!normalized) return false;
	const row = productId
		? await db
				.prepare(
					`SELECT id FROM shop_subscriptions
					 WHERE site_id = ?1 AND email = ?2 AND product_id = ?3 AND status IN ('active', 'trialing')
					 LIMIT 1`
				)
				.bind(siteId, normalized, productId)
				.first<{ id: string }>()
		: await db
				.prepare(
					`SELECT id FROM shop_subscriptions
					 WHERE site_id = ?1 AND email = ?2 AND status IN ('active', 'trialing')
					 LIMIT 1`
				)
				.bind(siteId, normalized)
				.first<{ id: string }>();
	return Boolean(row);
}

export interface CreatePendingSubscriptionInput {
	siteId: string;
	productId: string;
	email: string;
	provider: string;
	billingInterval: BillingInterval;
	priceCents: number;
	currency: string;
	metadata?: Record<string, unknown>;
}

export async function createPendingSubscription(
	db: D1Like,
	input: CreatePendingSubscriptionInput
): Promise<SubscriptionRow> {
	const id = crypto.randomUUID();
	const now = new Date().toISOString();
	const accessKey = newAccessKey();
	await db
		.prepare(
			`INSERT INTO shop_subscriptions
			 (id, site_id, product_id, email, provider, status, billing_interval, price_cents, currency, access_key, metadata, created_at, updated_at)
			 VALUES (?1, ?2, ?3, ?4, ?5, 'incomplete', ?6, ?7, ?8, ?9, ?10, ?11, ?11)`
		)
		.bind(
			id,
			input.siteId,
			input.productId,
			input.email.trim().toLowerCase(),
			input.provider,
			input.billingInterval,
			input.priceCents,
			input.currency,
			accessKey,
			JSON.stringify(input.metadata ?? {}),
			now
		)
		.run();
	const row = await getSubscription(db, input.siteId, id);
	if (!row) throw new Error('Subscription not found after creation.');
	return row;
}

export interface ProviderSubscriptionSync {
	subscriptionId?: string;
	provider: string;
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

/**
 * Idempotently updates a subscription record from a verified provider webhook event.
 * Matches either by LightFrame `subscriptionId` (from checkout metadata) or by `(provider, providerSubscriptionId)`.
 */
export async function syncSubscriptionFromProvider(
	db: D1Like,
	siteId: string,
	sync: ProviderSubscriptionSync
): Promise<{ previousStatus: SubscriptionStatus | null; subscription: SubscriptionRow } | null> {
	let existing: SubscriptionRow | null = null;
	if (sync.subscriptionId) {
		existing = await getSubscription(db, siteId, sync.subscriptionId);
	}
	if (!existing && sync.providerSubscriptionId) {
		existing = await getSubscriptionByProviderId(db, siteId, sync.provider, sync.providerSubscriptionId);
	}
	if (!existing) return null;

	const now = new Date().toISOString();
	await db
		.prepare(
			`UPDATE shop_subscriptions
			 SET provider_subscription_id = CASE WHEN ?1 <> '' THEN ?1 ELSE provider_subscription_id END,
			     provider_customer_id = CASE WHEN ?2 <> '' THEN ?2 ELSE provider_customer_id END,
			     customer_name = CASE WHEN ?3 <> '' THEN ?3 ELSE customer_name END,
			     email = CASE WHEN ?4 <> '' THEN ?4 ELSE email END,
			     status = ?5,
			     current_period_start = COALESCE(?6, current_period_start),
			     current_period_end = COALESCE(?7, current_period_end),
			     cancel_at_period_end = COALESCE(?8, cancel_at_period_end),
			     canceled_at = COALESCE(?9, canceled_at),
			     updated_at = ?10
			 WHERE id = ?11 AND site_id = ?12`
		)
		.bind(
			sync.providerSubscriptionId,
			sync.providerCustomerId ?? '',
			(sync.customerName ?? '').slice(0, 200),
			sync.email ? sync.email.trim().toLowerCase() : '',
			sync.status,
			sync.currentPeriodStart ?? null,
			sync.currentPeriodEnd ?? null,
			sync.cancelAtPeriodEnd === undefined ? null : sync.cancelAtPeriodEnd ? 1 : 0,
			sync.canceledAt ?? null,
			now,
			existing.id,
			siteId
		)
		.run();

	const updated = await getSubscription(db, siteId, existing.id);
	if (!updated) return null;
	return { previousStatus: existing.status, subscription: updated };
}
