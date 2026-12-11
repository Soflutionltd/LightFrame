import { readFileSync } from 'node:fs';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import { describe, expect, it, vi } from 'vitest';
import type { D1Like } from '#lib/db/d1-adapter.js';
import type { Site } from '#lib/types/site.js';
import { HUB_PROTOCOL_VERSION, parseHubSiteStatus } from '#lib/hub/protocol.js';
import {
	authenticateHubToken,
	createHubPairing,
	createHubSsoTicket,
	exchangeHubPairing,
	extractHubBearer,
	HUB_PAIR_TTL_MS,
	HUB_SSO_TTL_MS,
	listSiteHubLinks,
	normalizePairingCode,
	redeemHubSsoTicket,
	revokeHubLink,
	sanitizeHubOrigin,
	signBetterAuthCookieValue,
	updateHubLinkSso
} from './links.js';
import { buildHubSiteStatus, pushHubHeartbeats } from './status.js';

function wrapSqlite(raw: DatabaseSync): D1Like {
	return {
		prepare(query: string) {
			const statement = (values: unknown[]) => ({
				bind: (...next: unknown[]) => statement(next),
				first: async <T>() =>
					(raw.prepare(query).get(...(values as SQLInputValue[])) as T | undefined) ?? null,
				all: async <T>() => ({
					results: raw.prepare(query).all(...(values as SQLInputValue[])) as T[]
				}),
				run: async () => {
					const res = raw.prepare(query).run(...(values as SQLInputValue[]));
					return { success: true, meta: { changes: Number(res.changes ?? 0) } };
				}
			});
			return statement([]);
		}
	} as unknown as D1Like;
}

function createMemoryDbs(): { contentDb: D1Like; authDb: D1Like; rawContent: DatabaseSync } {
	const rawContent = new DatabaseSync(':memory:');
	rawContent.exec(`
		CREATE TABLE sites (
			id TEXT PRIMARY KEY,
			user_id TEXT NOT NULL,
			name TEXT NOT NULL,
			slug TEXT NOT NULL,
			domain TEXT,
			settings TEXT DEFAULT '{}',
			created_at TEXT DEFAULT (datetime('now')),
			updated_at TEXT DEFAULT (datetime('now'))
		);
		CREATE TABLE site_members (
			site_id TEXT NOT NULL,
			user_id TEXT NOT NULL,
			role TEXT NOT NULL,
			created_at TEXT DEFAULT (datetime('now')),
			PRIMARY KEY (site_id, user_id)
		);
		CREATE TABLE pages (
			id TEXT PRIMARY KEY,
			site_id TEXT NOT NULL,
			deleted_at TEXT
		);
		CREATE TABLE posts (
			id TEXT PRIMARY KEY,
			site_id TEXT NOT NULL,
			deleted_at TEXT
		);
		CREATE TABLE instance_settings (
			key TEXT PRIMARY KEY,
			value TEXT NOT NULL
		);
		CREATE TABLE d1_migrations (
			id INTEGER PRIMARY KEY AUTOINCREMENT,
			name TEXT NOT NULL
		);
		CREATE TABLE backup_settings (
			site_id TEXT PRIMARY KEY,
			frequency TEXT NOT NULL DEFAULT 'off',
			updated_at TEXT
		);
		CREATE TABLE backup_runs (
			id TEXT PRIMARY KEY,
			site_id TEXT NOT NULL,
			kind TEXT NOT NULL,
			state TEXT NOT NULL,
			created_at TEXT NOT NULL,
			finished_at TEXT
		);
		CREATE TABLE speed_scans (
			id TEXT PRIMARY KEY,
			site_id TEXT NOT NULL,
			issue_count INTEGER NOT NULL DEFAULT 0,
			created_at TEXT NOT NULL
		);
		CREATE TABLE security_scans (
			id TEXT PRIMARY KEY,
			site_id TEXT NOT NULL,
			findings TEXT NOT NULL DEFAULT '[]',
			created_at TEXT NOT NULL
		);
	`);
	rawContent.exec(readFileSync('migrations/0067_hub_links.sql', 'utf8'));

	const rawAuth = new DatabaseSync(':memory:');
	rawAuth.exec(readFileSync('migrations/0000_auth.sql', 'utf8'));
	rawAuth.exec(readFileSync('migrations/0002_two_factor.sql', 'utf8'));
	rawAuth.exec(`
		CREATE TABLE IF NOT EXISTS security_scans (
			id TEXT PRIMARY KEY,
			site_id TEXT NOT NULL,
			findings TEXT NOT NULL DEFAULT '[]',
			created_at TEXT NOT NULL
		);
	`);

	return {
		contentDb: wrapSqlite(rawContent),
		authDb: wrapSqlite(rawAuth),
		rawContent
	};
}

async function seedSiteAndUsers(contentDb: D1Like, authDb: D1Like): Promise<Site> {
	await authDb
		.prepare(
			`INSERT INTO user (id, name, email, twoFactorEnabled) VALUES
			 ('owner-1', 'Alice Owner', 'alice@example.com', 1),
			 ('admin-1', 'Bob Admin', 'bob@example.com', 1),
			 ('editor-1', 'Claire Editor', 'claire@example.com', 0)`
		)
		.run();

	await contentDb
		.prepare(`INSERT INTO sites (id, user_id, name, slug, domain) VALUES ('site-1', 'owner-1', 'Atelier Demo', 'atelier', 'atelier.example.com')`)
		.run();
	await contentDb
		.prepare(
			`INSERT INTO site_members (site_id, user_id, role) VALUES
			 ('site-1', 'admin-1', 'admin'),
			 ('site-1', 'editor-1', 'editor')`
		)
		.run();
	await contentDb
		.prepare(`INSERT INTO d1_migrations (name) VALUES ('0067_hub_links.sql')`)
		.run();
	await contentDb
		.prepare(`INSERT INTO pages (id, site_id) VALUES ('p1', 'site-1'), ('p2', 'site-1')`)
		.run();
	await contentDb
		.prepare(`INSERT INTO posts (id, site_id) VALUES ('post1', 'site-1')`)
		.run();
	await contentDb
		.prepare(`INSERT INTO backup_settings (site_id, frequency) VALUES ('site-1', 'daily')`)
		.run();
	await contentDb
		.prepare(
			`INSERT INTO backup_runs (id, site_id, kind, state, created_at, finished_at)
			 VALUES ('b1', 'site-1', 'backup', 'done', '2026-12-10T03:00:00.000Z', '2026-12-10T03:02:00.000Z')`
		)
		.run();
	await contentDb
		.prepare(
			`INSERT INTO speed_scans (id, site_id, issue_count, created_at)
			 VALUES ('sp1', 'site-1', 2, '2026-12-10T04:00:00.000Z')`
		)
		.run();

	return {
		id: 'site-1',
		user_id: 'owner-1',
		name: 'Atelier Demo',
		slug: 'atelier',
		domain: 'atelier.example.com',
		is_published: true,
		extensions: ['blog'],
		settings: {},
		created_at: '2026-01-01T00:00:00.000Z',
		updated_at: '2026-01-01T00:00:00.000Z'
	} as unknown as Site;
}

describe('hub protocol & pairing links', () => {
	it('normalizes pairing codes and sanitizes hub origins', () => {
		expect(normalizePairingCode(' lfh-ab23-cd45-ef67 ')).toBe('LFH-AB23-CD45-EF67');
		expect(normalizePairingCode('ab23cd45ef67')).toBe('LFH-AB23-CD45-EF67');
		expect(normalizePairingCode('short')).toBe('');
		expect(sanitizeHubOrigin('https://hub.example.com/some/path?x=1')).toBe('https://hub.example.com');
		expect(sanitizeHubOrigin('http://localhost:5173/admin')).toBe('http://localhost:5173');
		expect(sanitizeHubOrigin('http://insecure.example.com')).toBeNull();
		expect(sanitizeHubOrigin('javascript:alert(1)')).toBeNull();
	});

	it('creates a one-time pairing code, exchanges it once, and authenticates Bearer lfh_ tokens', async () => {
		const { contentDb, authDb } = createMemoryDbs();
		await seedSiteAndUsers(contentDb, authDb);
		const now = Date.parse('2026-12-10T10:00:00.000Z');

		const pairing = await createHubPairing(contentDb, {
			siteId: 'site-1',
			userId: 'admin-1',
			hubLabel: 'Hub Agence',
			allowSso: true,
			now
		});
		expect(pairing.code).toMatch(/^LFH-[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}$/);

		const exchanged = await exchangeHubPairing(contentDb, {
			code: pairing.code.toLowerCase(),
			hubName: 'Hub Agence Production',
			hubOrigin: 'https://hub.example.com',
			pushToken: 'lfhp_secret_push_token',
			instanceSecret: 'test-instance-secret-32-chars-min',
			now: now + 10_000
		});
		expect(exchanged.status).toBe('ok');
		if (exchanged.status !== 'ok') return;
		expect(exchanged.pullToken.startsWith('lfh_')).toBe(true);
		expect(exchanged.effectiveRole).toBe('admin');

		// Replaying the same code must fail
		const replay = await exchangeHubPairing(contentDb, {
			code: pairing.code,
			hubName: 'Attacker Hub',
			now: now + 20_000
		});
		expect(replay.status).toBe('invalid');

		// Bearer extraction & authentication
		const req = new Request('https://atelier.example.com/api/hub/v1/status', {
			headers: { authorization: `Bearer ${exchanged.pullToken}` }
		});
		expect(extractHubBearer(req)).toBe(exchanged.pullToken);

		const authed = await authenticateHubToken(contentDb, exchanged.pullToken);
		expect(authed?.link.id).toBe(exchanged.link.id);
		expect(authed?.effectiveRole).toBe('admin');

		// Downgrading the user to editor immediately invalidates the Hub token
		await contentDb
			.prepare(`UPDATE site_members SET role = 'editor' WHERE site_id = 'site-1' AND user_id = 'admin-1'`)
			.run();
		const blocked = await authenticateHubToken(contentDb, exchanged.pullToken);
		expect(blocked).toBeNull();
	});

	it('rejects expired pairing codes', async () => {
		const { contentDb, authDb } = createMemoryDbs();
		await seedSiteAndUsers(contentDb, authDb);
		const now = Date.parse('2026-12-10T10:00:00.000Z');
		const pairing = await createHubPairing(contentDb, {
			siteId: 'site-1',
			userId: 'owner-1',
			hubLabel: 'Hub',
			now
		});

		const expired = await exchangeHubPairing(contentDb, {
			code: pairing.code,
			hubName: 'Hub',
			now: now + HUB_PAIR_TTL_MS + 1000
		});
		expect(expired.status).toBe('expired');
	});

	it('enforces owner vs admin visibility and revocation permissions', async () => {
		const { contentDb, authDb } = createMemoryDbs();
		await seedSiteAndUsers(contentDb, authDb);

		const ownerPairing = await createHubPairing(contentDb, { siteId: 'site-1', userId: 'owner-1', hubLabel: 'Hub Owner' });
		const ownerLink = await exchangeHubPairing(contentDb, { code: ownerPairing.code, hubName: 'Hub Owner' });
		expect(ownerLink.status).toBe('ok');

		const adminPairing = await createHubPairing(contentDb, { siteId: 'site-1', userId: 'admin-1', hubLabel: 'Hub Admin' });
		const adminLink = await exchangeHubPairing(contentDb, { code: adminPairing.code, hubName: 'Hub Admin' });
		expect(adminLink.status).toBe('ok');
		if (ownerLink.status !== 'ok' || adminLink.status !== 'ok') return;

		// Owner sees both links; admin sees only their own
		const ownerView = await listSiteHubLinks(contentDb, authDb, {
			siteId: 'site-1',
			viewerUserId: 'owner-1',
			viewerRole: 'owner'
		});
		expect(ownerView).toHaveLength(2);

		const adminView = await listSiteHubLinks(contentDb, authDb, {
			siteId: 'site-1',
			viewerUserId: 'admin-1',
			viewerRole: 'admin'
		});
		expect(adminView).toHaveLength(1);
		expect(adminView[0].id).toBe(adminLink.link.id);

		// Admin cannot revoke owner's link
		const forbidden = await revokeHubLink(contentDb, {
			linkId: ownerLink.link.id,
			siteId: 'site-1',
			actorUserId: 'admin-1',
			actorRole: 'admin'
		});
		expect(forbidden).toBe('forbidden');

		// Owner can revoke admin's link
		const revoked = await revokeHubLink(contentDb, {
			linkId: adminLink.link.id,
			siteId: 'site-1',
			actorUserId: 'owner-1',
			actorRole: 'owner'
		});
		expect(revoked).toBe('revoked');
		expect(await authenticateHubToken(contentDb, adminLink.pullToken)).toBeNull();
	});

	it('issues 30-second single-use SSO tickets only when allowSso is enabled', async () => {
		const { contentDb, authDb } = createMemoryDbs();
		await seedSiteAndUsers(contentDb, authDb);
		const now = Date.parse('2026-12-10T10:00:00.000Z');

		const pairing = await createHubPairing(contentDb, {
			siteId: 'site-1',
			userId: 'owner-1',
			allowSso: false,
			now
		});
		const exchanged = await exchangeHubPairing(contentDb, { code: pairing.code, hubName: 'Hub', now });
		expect(exchanged.status).toBe('ok');
		if (exchanged.status !== 'ok') return;

		// Refused when allowSso is false
		expect(await createHubSsoTicket(contentDb, { link: exchanged.link, now })).toBeNull();

		// Enable SSO and issue ticket
		const updated = await updateHubLinkSso(contentDb, {
			linkId: exchanged.link.id,
			siteId: 'site-1',
			actorUserId: 'owner-1',
			actorRole: 'owner',
			allowSso: true
		});
		expect(updated).toBe('updated');

		const authed = await authenticateHubToken(contentDb, exchanged.pullToken);
		expect(authed?.link.allowSso).toBe(true);
		if (!authed) return;

		const issued = await createHubSsoTicket(contentDb, { link: authed.link, now });
		expect(issued?.ticket.startsWith('lfhsso_')).toBe(true);
		if (!issued) return;

		// Expired ticket fails
		expect(await redeemHubSsoTicket(contentDb, issued.ticket, now + HUB_SSO_TTL_MS + 1000)).toBeNull();

		// Fresh ticket succeeds once, then replay fails
		const issued2 = await createHubSsoTicket(contentDb, { link: authed.link, now });
		expect(issued2).not.toBeNull();
		if (!issued2) return;

		const redeemed = await redeemHubSsoTicket(contentDb, issued2.ticket, now + 5_000);
		expect(redeemed?.userId).toBe('owner-1');
		expect(redeemed?.siteId).toBe('site-1');

		const replay = await redeemHubSsoTicket(contentDb, issued2.ticket, now + 6_000);
		expect(replay).toBeNull();
	});

	it('signs Better Auth session cookie values with exact HMAC-SHA256 base64 format', async () => {
		const secret = 'super-secret-better-auth-key';
		const token = 'session-token-12345';
		const signed = await signBetterAuthCookieValue(token, secret);

		const dot = signed.lastIndexOf('.');
		expect(dot).toBeGreaterThan(0);
		expect(signed.slice(0, dot)).toBe(token);
		const sigB64 = signed.slice(dot + 1);
		expect(sigB64.endsWith('=')).toBe(true);
		expect(sigB64.length).toBe(44);

		// Independently verify with Web Crypto HMAC-SHA256
		const key = await crypto.subtle.importKey(
			'raw',
			new TextEncoder().encode(secret),
			{ name: 'HMAC', hash: 'SHA-256' },
			false,
			['verify']
		);
		const rawSig = Uint8Array.from(atob(sigB64), (c) => c.charCodeAt(0));
		const valid = await crypto.subtle.verify('HMAC', key, rawSig, new TextEncoder().encode(token));
		expect(valid).toBe(true);
	});

	it('builds site status snapshots and pushes heartbeats to connected Hubs', async () => {
		const { contentDb, authDb } = createMemoryDbs();
		const site = await seedSiteAndUsers(contentDb, authDb);
		const secret = 'test-instance-secret-32-chars-min';

		const pairing = await createHubPairing(contentDb, { siteId: 'site-1', userId: 'owner-1', allowSso: true });
		const exchanged = await exchangeHubPairing(contentDb, {
			code: pairing.code,
			hubName: 'Agency Hub',
			hubOrigin: 'https://hub.example.com',
			pushToken: 'lfhp_push_123456',
			instanceSecret: secret
		});
		expect(exchanged.status).toBe('ok');
		if (exchanged.status !== 'ok') return;

		const status = await buildHubSiteStatus({
			contentDb,
			authDb,
			site,
			link: exchanged.link,
			origin: 'https://atelier.example.com',
			effectiveRole: 'owner',
			latestVersionOverride: '99.0.0'
		});

		expect(status.protocolVersion).toBe(HUB_PROTOCOL_VERSION);
		expect(status.siteUrl).toBe('https://atelier.example.com/s/atelier');
		expect(status.latestMigration).toBe('0067_hub_links.sql');
		expect(status.outdated).toBe(true);
		expect(status.updateKind).toBe('major');
		expect(status.pageCount).toBe(2);
		expect(status.postCount).toBe(1);
		expect(status.memberCount).toBe(3);
		expect(status.twoFactorEnabledCount).toBe(2);
		expect(status.backupFrequency).toBe('daily');
		expect(status.lastBackupAt).toBe('2026-12-10T03:02:00.000Z');
		expect(status.speedIssueCount).toBe(2);
		expect(status.alerts.some((a) => a.code === 'core_major_outdated')).toBe(true);
		expect(status.alerts.some((a) => a.code === 'members_without_2fa')).toBe(true);

		// Tolerant parser roundtrip
		const parsed = parseHubSiteStatus(JSON.parse(JSON.stringify(status)));
		expect(parsed?.siteId).toBe('site-1');
		expect(parsed?.pageCount).toBe(2);
		expect(parseHubSiteStatus({ invalid: true })).toBeNull();

		// Push heartbeat with mocked fetch
		const mockFetch = vi.fn(async () => new Response(JSON.stringify({ ok: true }), { status: 200 }));
		const report = await pushHubHeartbeats({
			contentDb,
			authDb,
			getSite: async (id) => (id === 'site-1' ? site : null),
			instanceSecret: secret,
			publicOrigin: 'https://atelier.example.com',
			fetchImpl: mockFetch as unknown as typeof fetch
		});

		expect(report).toEqual({ pushed: 1, failed: 0, skipped: 0 });
		expect(mockFetch).toHaveBeenCalledTimes(1);
		const [calledUrl, init] = mockFetch.mock.calls[0] as unknown as [string, RequestInit];
		expect(calledUrl).toBe('https://hub.example.com/api/v1/heartbeat');
		expect((init.headers as Record<string, string>).authorization).toBe('Bearer lfhp_push_123456');
	});
});
