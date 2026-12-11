/**
 * LIGHTFRAME — Site Event Bus (inter-extension events & signed outbound webhooks).
 *
 * Lets core modules and extensions (Shop, Subscriptions, Forms, Membership, Billing, CRM,
 * satellite Workers) react to site lifecycle events without tight coupling.
 *
 * Security & portability:
 * - Zero direct `cloudflare:workers` imports (works on Cloudflare Workers & Node/VPS).
 * - Outbound webhook URLs validated with strict anti-SSRF HTTPS rules.
 * - HMAC-SHA256 signature (`X-LightFrame-Signature: t=<sec>,v1=<hex>`) using per-subscription AES-GCM secrets.
 * - Automatic retry on 5xx/network failure (1 retry) and circuit-breaker after 10 consecutive failures.
 * - Bounded retention in `site_event_log` (14 days / 500 entries per site).
 */
import type { D1Like } from '#lib/db/d1-adapter.js';
import { decryptSecret, encryptSecret } from '#lib/server/backup/secret.js';
import { validateConnectorUrl } from '#lib/server/mcp-connectors/store.js';

export const SITE_EVENT_TYPES = [
	'shop.order.paid',
	'shop.order.refunded',
	'shop.subscription.activated',
	'shop.subscription.renewed',
	'shop.subscription.payment_failed',
	'shop.subscription.canceled',
	'shop.product.low_stock',
	'inquiry.received',
	'post.published',
	'page.published'
] as const;

export type SiteEventType = (typeof SITE_EVENT_TYPES)[number];

const VALID_EVENT_SET: ReadonlySet<string> = new Set(SITE_EVENT_TYPES);
const SECRET_PURPOSE = 'site-event-webhook-secret';
const WEBHOOK_TIMEOUT_MS = 8_000;
const MAX_CONSECUTIVE_FAILURES = 10;
const LOG_RETENTION_DAYS = 14;
const MAX_LOG_ENTRIES_PER_SITE = 500;

export function isSiteEventType(value: unknown): value is SiteEventType {
	return typeof value === 'string' && VALID_EVENT_SET.has(value);
}

export interface SiteEventEnvelope<T extends Record<string, unknown> = Record<string, unknown>> {
	id: string;
	siteId: string;
	type: SiteEventType;
	source: string;
	occurredAt: string;
	data: T;
}

export interface SiteEventSubscriptionRow {
	id: string;
	site_id: string;
	name: string;
	extension_id: string | null;
	endpoint_url: string;
	events_json: string;
	secret_enc: string;
	enabled: number;
	last_status: string | null;
	last_error: string | null;
	last_delivered_at: string | null;
	failure_count: number;
	created_at: string;
	updated_at: string;
}

export interface SiteEventSubscriptionSummary {
	id: string;
	siteId: string;
	name: string;
	extensionId: string | null;
	endpointUrl: string;
	events: SiteEventType[];
	enabled: boolean;
	lastStatus: string | null;
	lastError: string | null;
	lastDeliveredAt: string | null;
	failureCount: number;
	createdAt: string;
	updatedAt: string;
}

export interface SiteEventLogEntry {
	id: string;
	siteId: string;
	eventType: SiteEventType;
	source: string;
	payload: Record<string, unknown>;
	deliveredCount: number;
	failedCount: number;
	createdAt: string;
}

export type InProcessSiteEventListener = (event: SiteEventEnvelope) => Promise<void> | void;

const inProcessListeners = new Set<InProcessSiteEventListener>();

/** Registers an in-process listener (used by built-in extensions or tests). Returns an unsubscribe function. */
export function registerSiteEventListener(listener: InProcessSiteEventListener): () => void {
	inProcessListeners.add(listener);
	return () => {
		inProcessListeners.delete(listener);
	};
}

function toHex(bytes: Uint8Array): string {
	return [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
}

function timingSafeEqual(a: string, b: string): boolean {
	if (a.length !== b.length) return false;
	let diff = 0;
	for (let i = 0; i < a.length; i += 1) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
	return diff === 0;
}

/** Signs a serialized JSON payload using HMAC-SHA256 (`t=<unixSec>,v1=<hex>`). */
export async function signSiteEventPayload(
	payload: string,
	secret: string,
	timestampSec = Math.floor(Date.now() / 1000)
): Promise<string> {
	const key = await crypto.subtle.importKey(
		'raw',
		new TextEncoder().encode(secret),
		{ name: 'HMAC', hash: 'SHA-256' },
		false,
		['sign']
	);
	const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(`${timestampSec}.${payload}`));
	return `t=${timestampSec},v1=${toHex(new Uint8Array(sig))}`;
}

/** Verifies an `X-LightFrame-Signature` header (`t=<sec>,v1=<hex>`) with a 5-minute replay window. */
export async function verifySiteEventSignature(
	payload: string,
	header: string | null,
	secret: string,
	nowMs = Date.now()
): Promise<boolean> {
	if (!header || !secret) return false;
	const parts = header.split(',').map((p) => p.trim());
	const tPart = parts.find((p) => p.startsWith('t='));
	const v1Parts = parts.filter((p) => p.startsWith('v1=')).map((p) => p.slice(3));
	const timestamp = tPart ? Number(tPart.slice(2)) : NaN;
	if (!Number.isFinite(timestamp) || v1Parts.length === 0) return false;
	if (Math.abs(nowMs / 1000 - timestamp) > 300) return false;
	const expectedHeader = await signSiteEventPayload(payload, secret, timestamp);
	const expectedSig = expectedHeader.split('v1=')[1] ?? '';
	return v1Parts.some((candidate) => timingSafeEqual(candidate, expectedSig));
}

function parseEventsJson(raw: string): SiteEventType[] {
	try {
		const parsed: unknown = JSON.parse(raw);
		if (!Array.isArray(parsed)) return [];
		return parsed.filter(isSiteEventType);
	} catch {
		return [];
	}
}

function toSummary(row: SiteEventSubscriptionRow): SiteEventSubscriptionSummary {
	return {
		id: row.id,
		siteId: row.site_id,
		name: row.name,
		extensionId: row.extension_id,
		endpointUrl: row.endpoint_url,
		events: parseEventsJson(row.events_json),
		enabled: row.enabled === 1,
		lastStatus: row.last_status,
		lastError: row.last_error,
		lastDeliveredAt: row.last_delivered_at,
		failureCount: row.failure_count,
		createdAt: row.created_at,
		updatedAt: row.updated_at
	};
}

export async function listEventSubscriptions(
	db: D1Like,
	siteId: string
): Promise<SiteEventSubscriptionSummary[]> {
	const { results } = await db
		.prepare('SELECT * FROM site_event_subscriptions WHERE site_id = ?1 ORDER BY created_at DESC LIMIT 100')
		.bind(siteId)
		.all<SiteEventSubscriptionRow>();
	return (results ?? []).map(toSummary);
}

export interface UpsertEventSubscriptionInput {
	id?: string;
	name: string;
	extensionId?: string | null;
	endpointUrl: string;
	events: readonly SiteEventType[];
	enabled?: boolean;
	/** Optional explicit signing secret; auto-generated on creation when omitted. */
	signingSecret?: string;
}

function generateSigningSecret(): string {
	const bytes = crypto.getRandomValues(new Uint8Array(24));
	return `lfwh_${toHex(bytes)}`;
}

export async function upsertEventSubscription(
	db: D1Like,
	siteId: string,
	input: UpsertEventSubscriptionInput,
	instanceSecret: string
): Promise<{ subscription: SiteEventSubscriptionSummary; signingSecret?: string }> {
	const name = input.name.trim().slice(0, 80);
	if (!name) throw new Error('Event subscription name is required.');
	const safeEndpointUrl = validateConnectorUrl(input.endpointUrl);

	const events = [...new Set(input.events.filter(isSiteEventType))];
	if (events.length === 0) throw new Error('At least one valid event type is required.');

	const now = new Date().toISOString();
	const enabled = input.enabled === false ? 0 : 1;
	const extensionId = input.extensionId?.trim().slice(0, 64) || null;

	if (input.id) {
		const existing = await db
			.prepare('SELECT * FROM site_event_subscriptions WHERE id = ?1 AND site_id = ?2')
			.bind(input.id, siteId)
			.first<SiteEventSubscriptionRow>();
		if (!existing) throw new Error('Event subscription not found.');
		const plainSecret = input.signingSecret?.trim() || undefined;
		const secretEnc = plainSecret
			? await encryptSecret(plainSecret, instanceSecret, SECRET_PURPOSE)
			: existing.secret_enc;
		await db
			.prepare(
				`UPDATE site_event_subscriptions
				 SET name = ?1, extension_id = ?2, endpoint_url = ?3, events_json = ?4, secret_enc = ?5,
				     enabled = ?6, failure_count = CASE WHEN ?6 = 1 THEN 0 ELSE failure_count END, updated_at = ?7
				 WHERE id = ?8 AND site_id = ?9`
			)
			.bind(name, extensionId, safeEndpointUrl, JSON.stringify(events), secretEnc, enabled, now, input.id, siteId)
			.run();
		const updated = await db
			.prepare('SELECT * FROM site_event_subscriptions WHERE id = ?1 AND site_id = ?2')
			.bind(input.id, siteId)
			.first<SiteEventSubscriptionRow>();
		if (!updated) throw new Error('Event subscription not found after update.');
		return { subscription: toSummary(updated), ...(plainSecret ? { signingSecret: plainSecret } : {}) };
	}

	const id = crypto.randomUUID();
	const plainSecret = input.signingSecret?.trim() || generateSigningSecret();
	const secretEnc = await encryptSecret(plainSecret, instanceSecret, SECRET_PURPOSE);
	await db
		.prepare(
			`INSERT INTO site_event_subscriptions
			 (id, site_id, name, extension_id, endpoint_url, events_json, secret_enc, enabled, created_at, updated_at)
			 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?9)`
		)
		.bind(id, siteId, name, extensionId, safeEndpointUrl, JSON.stringify(events), secretEnc, enabled, now)
		.run();
	const created = await db
		.prepare('SELECT * FROM site_event_subscriptions WHERE id = ?1 AND site_id = ?2')
		.bind(id, siteId)
		.first<SiteEventSubscriptionRow>();
	if (!created) throw new Error('Event subscription not found after insert.');
	return { subscription: toSummary(created), signingSecret: plainSecret };
}

export async function deleteEventSubscription(db: D1Like, siteId: string, id: string): Promise<boolean> {
	const result = await db
		.prepare('DELETE FROM site_event_subscriptions WHERE id = ?1 AND site_id = ?2')
		.bind(id, siteId)
		.run();
	const changes = Number(
		(result as { meta?: { changes?: number }; changes?: number | bigint }).meta?.changes ??
			(result as { changes?: number | bigint }).changes ??
			0
	);
	return changes > 0;
}

export async function listEventLogs(
	db: D1Like,
	siteId: string,
	options: { eventType?: SiteEventType; limit?: number } = {}
): Promise<SiteEventLogEntry[]> {
	const limit = Math.max(1, Math.min(100, Math.floor(options.limit ?? 30)));
	const sql = options.eventType
		? 'SELECT * FROM site_event_log WHERE site_id = ?1 AND event_type = ?2 ORDER BY created_at DESC LIMIT ?3'
		: 'SELECT * FROM site_event_log WHERE site_id = ?1 ORDER BY created_at DESC LIMIT ?2';
	const stmt = options.eventType
		? db.prepare(sql).bind(siteId, options.eventType, limit)
		: db.prepare(sql).bind(siteId, limit);
	const { results } = await stmt.all<{
		id: string;
		site_id: string;
		event_type: string;
		source: string;
		payload_json: string;
		delivered_count: number;
		failed_count: number;
		created_at: string;
	}>();
	return (results ?? [])
		.filter((row) => isSiteEventType(row.event_type))
		.map((row) => {
			let payload: Record<string, unknown> = {};
			try {
				const parsed: unknown = JSON.parse(row.payload_json);
				if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
					payload = parsed as Record<string, unknown>;
				}
			} catch {
				payload = {};
			}
			return {
				id: row.id,
				siteId: row.site_id,
				eventType: row.event_type as SiteEventType,
				source: row.source,
				payload,
				deliveredCount: row.delivered_count,
				failedCount: row.failed_count,
				createdAt: row.created_at
			};
		});
}

async function deliverWebhookOnce(
	url: string,
	body: string,
	event: SiteEventEnvelope,
	secret: string,
	fetchFn: typeof fetch
): Promise<{ ok: boolean; status?: number; error?: string; retryable?: boolean }> {
	const signature = await signSiteEventPayload(body, secret);
	const controller = new AbortController();
	const timer = setTimeout(() => controller.abort(), WEBHOOK_TIMEOUT_MS);
	try {
		const res = await fetchFn(url, {
			method: 'POST',
			redirect: 'error',
			signal: controller.signal,
			headers: {
				'content-type': 'application/json',
				'user-agent': 'LightFrame-EventBus/1.0',
				'x-lightframe-event': event.type,
				'x-lightframe-delivery': event.id,
				'x-lightframe-signature': signature
			},
			body
		});
		if (res.ok) return { ok: true, status: res.status };
		return {
			ok: false,
			status: res.status,
			error: `HTTP ${res.status}`,
			retryable: res.status >= 500 || res.status === 429
		};
	} catch (err) {
		return {
			ok: false,
			error: err instanceof Error ? err.message.slice(0, 200) : 'Network error',
			retryable: true
		};
	} finally {
		clearTimeout(timer);
	}
}

export interface EmitSiteEventOptions {
	source?: string;
	instanceSecret?: string;
	fetchFn?: typeof fetch;
}

export interface EmitSiteEventResult {
	eventId: string;
	deliveredCount: number;
	failedCount: number;
}

/**
 * Emits a site event to:
 * 1. In-process extension listeners,
 * 2. Matching enabled outbound webhooks (signed HMAC-SHA256, 1 retry on 5xx/network error),
 * 3. `site_event_log` for auditing and troubleshooting (with bounded retention).
 */
export async function emitSiteEvent<T extends Record<string, unknown>>(
	db: D1Like,
	siteId: string,
	eventType: SiteEventType,
	data: T,
	options: EmitSiteEventOptions = {}
): Promise<EmitSiteEventResult> {
	const eventId = crypto.randomUUID();
	const occurredAt = new Date().toISOString();
	const source = (options.source ?? 'core').slice(0, 64);
	const envelope: SiteEventEnvelope<T> = {
		id: eventId,
		siteId,
		type: eventType,
		source,
		occurredAt,
		data
	};

	// 1. In-process listeners (isolated so one failing listener never breaks others or webhooks)
	for (const listener of inProcessListeners) {
		try {
			await listener(envelope);
		} catch (err) {
			console.error(`[site-events] in-process listener failed for ${eventType}:`, err);
		}
	}

	// 2. Outbound webhooks
	let deliveredCount = 0;
	let failedCount = 0;
	const serialized = JSON.stringify(envelope);
	const fetchFn = options.fetchFn ?? fetch;

	const { results } = await db
		.prepare('SELECT * FROM site_event_subscriptions WHERE site_id = ?1 AND enabled = 1 LIMIT 50')
		.bind(siteId)
		.all<SiteEventSubscriptionRow>();

	const matching = (results ?? []).filter((sub) => parseEventsJson(sub.events_json).includes(eventType));
	const instanceSecret = options.instanceSecret ?? '';

	if (matching.length > 0 && instanceSecret) {
		await Promise.all(
			matching.map(async (sub) => {
				let safeUrl: string;
				try {
					safeUrl = validateConnectorUrl(sub.endpoint_url);
				} catch (err) {
					failedCount += 1;
					const msg = err instanceof Error ? err.message : 'Blocked endpoint URL';
					await db
						.prepare(
							'UPDATE site_event_subscriptions SET last_status = ?1, last_error = ?2, failure_count = failure_count + 1, enabled = 0, updated_at = ?3 WHERE id = ?4'
						)
						.bind('blocked', msg.slice(0, 200), occurredAt, sub.id)
						.run();
					return;
				}
				let secret = '';
				try {
					secret = await decryptSecret(sub.secret_enc, instanceSecret, SECRET_PURPOSE);
				} catch {
					failedCount += 1;
					return;
				}
				let outcome = await deliverWebhookOnce(safeUrl, serialized, envelope, secret, fetchFn);
				if (!outcome.ok && outcome.retryable) {
					outcome = await deliverWebhookOnce(safeUrl, serialized, envelope, secret, fetchFn);
				}
				if (outcome.ok) {
					deliveredCount += 1;
					await db
						.prepare(
							'UPDATE site_event_subscriptions SET last_status = ?1, last_error = NULL, last_delivered_at = ?2, failure_count = 0, updated_at = ?2 WHERE id = ?3'
						)
						.bind(String(outcome.status ?? 200), occurredAt, sub.id)
						.run();
				} else {
					failedCount += 1;
					const nextFailures = sub.failure_count + 1;
					const keepEnabled = nextFailures >= MAX_CONSECUTIVE_FAILURES ? 0 : 1;
					await db
						.prepare(
							'UPDATE site_event_subscriptions SET last_status = ?1, last_error = ?2, failure_count = ?3, enabled = ?4, updated_at = ?5 WHERE id = ?6'
						)
						.bind(
							outcome.status ? String(outcome.status) : 'error',
							(outcome.error ?? 'Delivery failed').slice(0, 200),
							nextFailures,
							keepEnabled,
							occurredAt,
							sub.id
						)
						.run();
				}
			})
		);
	}

	// 3. Persist event log & prune old entries
	const truncatedPayload = JSON.stringify(data).slice(0, 8192);
	await db
		.prepare(
			`INSERT INTO site_event_log (id, site_id, event_type, source, payload_json, delivered_count, failed_count, created_at)
			 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)`
		)
		.bind(eventId, siteId, eventType, source, truncatedPayload, deliveredCount, failedCount, occurredAt)
		.run();

	const cutoff = new Date(Date.now() - LOG_RETENTION_DAYS * 86_400_000).toISOString();
	await db
		.prepare('DELETE FROM site_event_log WHERE site_id = ?1 AND created_at < ?2')
		.bind(siteId, cutoff)
		.run();
	await db
		.prepare(
			`DELETE FROM site_event_log WHERE site_id = ?1 AND id NOT IN (
				SELECT id FROM site_event_log WHERE site_id = ?1 ORDER BY created_at DESC LIMIT ?2
			)`
		)
		.bind(siteId, MAX_LOG_ENTRIES_PER_SITE)
		.run();

	return { eventId, deliveredCount, failedCount };
}
