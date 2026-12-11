/**
 * LIGHTFRAME — MCP tools for the Site Event Bus & Shop Subscriptions.
 *
 * Lets an authorized assistant inspect recent emitted site events, configure outbound signed
 * webhooks for extensions/automations, and review recurring shop subscriptions.
 */
import * as z from 'zod';
import { getServerD1 } from '#lib/db/server.js';
import { getEnvString } from '#lib/server/platform.js';
import { requireSiteAccess } from '#lib/server/site-access.js';
import { listSubscriptions } from '#lib/server/shop/subscriptions.js';
import {
	listEventLogs,
	listEventSubscriptions,
	SITE_EVENT_TYPES,
	upsertEventSubscription
} from '#lib/server/site-events.js';
import { DRAFT_WRITE, READ_ONLY, defineTool, eventOf, failure, success } from './shared.js';

const EVENT_ENUM = z.enum(SITE_EVENT_TYPES);
const SUB_STATUS_ENUM = z.enum(['incomplete', 'trialing', 'active', 'past_due', 'canceled', 'expired']);

const siteEventsList = defineTool(
	{
		name: 'site_events_list',
		title: 'List recent site events',
		description: 'List recent events emitted on the site event bus (shop orders, subscriptions, forms, publishing).',
		inputSchema: z.object({
			site_id: z.string().describe('Site id from site_overview.'),
			event_type: EVENT_ENUM.optional(),
			limit: z.number().int().min(1).max(100).default(30)
		}),
		annotations: READ_ONLY
	},
	async (caller, input) => {
		const { site } = await requireSiteAccess(eventOf(caller), input.site_id, 'editor');
		const db = getServerD1();
		if (!db) return failure('Database unavailable.');
		const events = await listEventLogs(db, site.id, {
			eventType: input.event_type,
			limit: input.limit
		});
		return success({
			conclusion: `${events.length} event(s) found on "${site.name}".`,
			available_event_types: SITE_EVENT_TYPES,
			events
		});
	}
);

const siteEventWebhooksList = defineTool(
	{
		name: 'site_event_webhooks_list',
		title: 'List event webhook subscriptions',
		description: 'List configured outbound webhook subscriptions listening to the site event bus (no secrets returned).',
		inputSchema: z.object({
			site_id: z.string().describe('Site id from site_overview.')
		}),
		annotations: READ_ONLY
	},
	async (caller, input) => {
		const { site } = await requireSiteAccess(eventOf(caller), input.site_id, 'admin');
		const db = getServerD1();
		if (!db) return failure('Database unavailable.');
		const webhooks = await listEventSubscriptions(db, site.id);
		return success({
			conclusion: `${webhooks.length} event webhook(s) configured on "${site.name}".`,
			webhooks
		});
	}
);

const siteEventWebhookUpsert = defineTool(
	{
		name: 'site_event_webhook_upsert',
		title: 'Create or update an event webhook',
		description:
			'Create or update an HTTPS outbound webhook subscribed to site events (admin role). Deliveries are signed with HMAC-SHA256.',
		inputSchema: z.object({
			site_id: z.string().describe('Site id from site_overview.'),
			id: z.string().optional(),
			name: z.string().min(1).max(80),
			endpoint_url: z.string().url(),
			events: z.array(EVENT_ENUM).min(1),
			extension_id: z.string().max(64).optional(),
			enabled: z.boolean().default(true)
		}),
		annotations: DRAFT_WRITE
	},
	async (caller, input) => {
		const { site } = await requireSiteAccess(eventOf(caller), input.site_id, 'admin');
		const db = getServerD1();
		if (!db) return failure('Database unavailable.');
		const instanceSecret = getEnvString('BETTER_AUTH_SECRET');
		if (!instanceSecret) return failure('Instance secret not configured.');
		try {
			const result = await upsertEventSubscription(
				db,
				site.id,
				{
					id: input.id,
					name: input.name,
					endpointUrl: input.endpoint_url,
					events: input.events,
					extensionId: input.extension_id,
					enabled: input.enabled
				},
				instanceSecret
			);
			return success({
				conclusion: result.signingSecret
					? `Event webhook "${result.subscription.name}" created on "${site.name}".`
					: `Event webhook "${result.subscription.name}" updated on "${site.name}".`,
				subscription: result.subscription
			});
		} catch (err) {
			return failure(err instanceof Error ? err.message : 'Unable to save event webhook.');
		}
	}
);

const shopSubscriptionsList = defineTool(
	{
		name: 'shop_subscriptions_list',
		title: 'List recurring shop subscriptions',
		description: 'List recurring shop subscriptions for the site, optionally filtered by status.',
		inputSchema: z.object({
			site_id: z.string().describe('Site id from site_overview.'),
			status: SUB_STATUS_ENUM.optional(),
			limit: z.number().int().min(1).max(200).default(100)
		}),
		annotations: READ_ONLY
	},
	async (caller, input) => {
		const { site } = await requireSiteAccess(eventOf(caller), input.site_id, 'editor');
		const db = getServerD1();
		if (!db) return failure('Database unavailable.');
		const subscriptions = await listSubscriptions(db, site.id, {
			status: input.status,
			limit: input.limit
		});
		return success({
			conclusion: `${subscriptions.length} subscription(s) found on "${site.name}".`,
			subscriptions: subscriptions.map((s) => ({
				id: s.id,
				product_id: s.product_id,
				product_title: s.product_title,
				email: s.email,
				customer_name: s.customer_name,
				provider: s.provider,
				status: s.status,
				billing_interval: s.billing_interval,
				price_cents: s.price_cents,
				currency: s.currency,
				current_period_end: s.current_period_end,
				cancel_at_period_end: Boolean(s.cancel_at_period_end)
			}))
		});
	}
);

export const eventTools = [siteEventsList, siteEventWebhooksList, siteEventWebhookUpsert, shopSubscriptionsList];
