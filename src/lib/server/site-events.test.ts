import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { D1Like } from '#lib/db/d1-adapter.js';
import {
	deleteEventSubscription,
	emitSiteEvent,
	listEventLogs,
	listEventSubscriptions,
	registerSiteEventListener,
	signSiteEventPayload,
	upsertEventSubscription,
	verifySiteEventSignature
} from './site-events.js';

const INSTANCE_SECRET = 'site-events-unit-test-secret-0123456789abcdef';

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

describe('site-events', () => {
	it('signs and verifies HMAC-SHA256 webhook payloads with replay protection', async () => {
		const payload = JSON.stringify({ id: 'evt-1', type: 'shop.order.paid' });
		const now = Date.now();
		const header = await signSiteEventPayload(payload, 'whsec_test_123', Math.floor(now / 1000));

		expect(await verifySiteEventSignature(payload, header, 'whsec_test_123', now)).toBe(true);
		expect(await verifySiteEventSignature(payload, header, 'wrong_secret', now)).toBe(false);
		expect(await verifySiteEventSignature(`${payload} `, header, 'whsec_test_123', now)).toBe(false);
		expect(await verifySiteEventSignature(payload, header, 'whsec_test_123', now + 10 * 60_000)).toBe(false);
	});

	it('rejects insecure or private webhook URLs (anti-SSRF)', async () => {
		const db = createSqliteD1();
		await expect(
			upsertEventSubscription(
				db,
				'site-1',
				{ name: 'Local', endpointUrl: 'http://127.0.0.1:8080/hook', events: ['shop.order.paid'] },
				INSTANCE_SECRET
			)
		).rejects.toThrow();
		await expect(
			upsertEventSubscription(
				db,
				'site-1',
				{ name: 'Metadata', endpointUrl: 'https://169.254.169.254/latest', events: ['shop.order.paid'] },
				INSTANCE_SECRET
			)
		).rejects.toThrow();
	});

	it('delivers signed events to matching webhooks, notifies in-process listeners, retries once on 500, and logs deliveries', async () => {
		const db = createSqliteD1();
		const { subscription, signingSecret } = await upsertEventSubscription(
			db,
			'site-1',
			{
				name: 'Membership Sync',
				extensionId: 'membership',
				endpointUrl: 'https://hooks.example.com/lightframe',
				events: ['shop.subscription.activated']
			},
			INSTANCE_SECRET
		);
		expect(signingSecret).toBeTruthy();

		const inProcess: string[] = [];
		const off = registerSiteEventListener((evt) => {
			inProcess.push(evt.type);
		});

		let attempts = 0;
		let receivedSignature: string | null = null;
		let receivedBody = '';
		const mockFetch: typeof fetch = async (_input, init) => {
			attempts += 1;
			receivedBody = String(init?.body ?? '');
			const headers = new Headers(init?.headers);
			receivedSignature = headers.get('x-lightframe-signature');
			if (attempts === 1) return new Response('temp error', { status: 503 });
			return new Response('ok', { status: 200 });
		};

		try {
			const res = await emitSiteEvent(
				db,
				'site-1',
				'shop.subscription.activated',
				{ subscriptionId: 'sub-1', email: 'alice@example.com' },
				{ source: 'shop', instanceSecret: INSTANCE_SECRET, fetchFn: mockFetch }
			);
			expect(res.deliveredCount).toBe(1);
			expect(res.failedCount).toBe(0);
			expect(attempts).toBe(2);
			expect(inProcess).toEqual(['shop.subscription.activated']);
			expect(await verifySiteEventSignature(receivedBody, receivedSignature, signingSecret!)).toBe(true);

			const subs = await listEventSubscriptions(db, 'site-1');
			expect(subs).toHaveLength(1);
			expect(subs[0].lastStatus).toBe('200');
			expect(subs[0].failureCount).toBe(0);

			const logs = await listEventLogs(db, 'site-1');
			expect(logs).toHaveLength(1);
			expect(logs[0].eventType).toBe('shop.subscription.activated');
			expect(logs[0].deliveredCount).toBe(1);

			expect(await deleteEventSubscription(db, 'site-1', subscription.id)).toBe(true);
			expect(await listEventSubscriptions(db, 'site-1')).toHaveLength(0);
		} finally {
			off();
		}
	});
});
