import { readFileSync } from 'node:fs';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import { describe, expect, it } from 'vitest';
import type { D1Like } from '#lib/db/d1-adapter.js';
import {
	authenticateMobileAccessToken,
	createPairing,
	exchangePairing,
	extractMobileBearer,
	listMobileDevices,
	MOBILE_ACCESS_TTL_MS,
	MOBILE_PAIR_TTL_MS,
	normalizePairingCode,
	refreshMobileSession,
	revokeMobileDevice,
	updateMobilePushToken
} from './sessions.js';

function memoryAuthDb(): D1Like {
	const raw = new DatabaseSync(':memory:');
	raw.exec(readFileSync('migrations/0000_auth.sql', 'utf8'));
	raw.exec(readFileSync('migrations/0002_two_factor.sql', 'utf8'));
	raw.exec(readFileSync('migrations/0019_user_locale.sql', 'utf8'));
	raw.exec(readFileSync('migrations/0062_user_identity.sql', 'utf8'));
	raw.exec(readFileSync('migrations/0064_mobile_sessions.sql', 'utf8'));
	return {
		prepare(query: string) {
			const statement = (values: unknown[]) => ({
				bind: (...next: unknown[]) => statement(next),
				first: async <T>() =>
					(raw.prepare(query).get(...(values as SQLInputValue[])) as T | undefined) ?? null,
				all: async <T>() => ({
					results: raw.prepare(query).all(...(values as SQLInputValue[])) as T[]
				}),
				run: async () => raw.prepare(query).run(...(values as SQLInputValue[]))
			});
			return statement([]);
		}
	} as unknown as D1Like;
}

describe('mobile sessions & pairing', () => {
	it('creates a one-time pairing code, exchanges it once, and authenticates Bearer lfm_ tokens', async () => {
		const db = memoryAuthDb();
		await db
			.prepare(
				`INSERT INTO user (id, name, email, username, displayUsername, twoFactorEnabled, locale)
				 VALUES ('u1', 'Alice Martin', 'alice@example.com', 'alice', 'Alice', 1, 'fr')`
			)
			.run();

		const t0 = new Date('2026-12-09T12:00:00Z');
		const pairing = await createPairing(db, 'u1', 'https://demo.example/', t0);
		expect(pairing.pairingUri).toBe(
			`lightframe://pair?origin=${encodeURIComponent('https://demo.example')}&code=${encodeURIComponent(pairing.code)}`
		);
		expect(normalizePairingCode(pairing.code.toLowerCase().replace(/-/g, ' '))).toHaveLength(24);

		// Exchange succeeds once (case- and dash-insensitive).
		const session = await exchangePairing(
			db,
			{
				code: pairing.code.toLowerCase().replace(/-/g, ''),
				deviceName: '  iPhone 16 Pro  ',
				platform: 'ios',
				appVersion: '1.0.0'
			},
			new Date(t0.getTime() + 10_000)
		);
		expect(session).not.toBeNull();
		expect(session!.accessToken.startsWith('lfm_')).toBe(true);
		expect(session!.refreshToken.startsWith('lfmr_')).toBe(true);
		expect(session!.device.deviceName).toBe('iPhone 16 Pro');
		expect(session!.device.platform).toBe('ios');

		// Reusing the same pairing code must fail.
		const replay = await exchangePairing(
			db,
			{ code: pairing.code, deviceName: 'Attacker', platform: 'android' },
			new Date(t0.getTime() + 15_000)
		);
		expect(replay).toBeNull();

		// Access token authenticates cleanly.
		const req = new Request('https://demo.example/api/mobile/v1/bootstrap', {
			headers: { authorization: `Bearer ${session!.accessToken}` }
		});
		expect(extractMobileBearer(req)).toBe(session!.accessToken);

		const auth = await authenticateMobileAccessToken(
			db,
			session!.accessToken,
			new Date(t0.getTime() + 20_000)
		);
		expect(auth?.user.id).toBe('u1');
		expect(auth?.user.twoFactorEnabled).toBe(true);
		expect(auth?.deviceId).toBe(session!.device.id);

		// Expired access token is rejected.
		const expiredAuth = await authenticateMobileAccessToken(
			db,
			session!.accessToken,
			new Date(t0.getTime() + MOBILE_ACCESS_TTL_MS + 60_000)
		);
		expect(expiredAuth).toBeNull();
	});

	it('rejects expired pairing codes', async () => {
		const db = memoryAuthDb();
		await db.prepare("INSERT INTO user (id, name, email) VALUES ('u1', 'Alice', 'alice@example.com')").run();
		const t0 = new Date('2026-12-09T12:00:00Z');
		const pairing = await createPairing(db, 'u1', 'https://demo.example', t0);
		const late = await exchangePairing(
			db,
			{ code: pairing.code },
			new Date(t0.getTime() + MOBILE_PAIR_TTL_MS + 1000)
		);
		expect(late).toBeNull();
	});

	it('rotates refresh tokens and revokes the entire session on replay', async () => {
		const db = memoryAuthDb();
		await db.prepare("INSERT INTO user (id, name, email) VALUES ('u1', 'Alice', 'alice@example.com')").run();
		const t0 = new Date('2026-12-09T12:00:00Z');
		const pairing = await createPairing(db, 'u1', 'https://demo.example', t0);
		const initial = (await exchangePairing(db, { code: pairing.code, deviceName: 'Pixel 9', platform: 'android' }, t0))!;

		const t1 = new Date(t0.getTime() + 30 * 60_000);
		const rotated = await refreshMobileSession(db, initial.refreshToken, t1);
		expect(rotated.status).toBe('ok');
		if (rotated.status !== 'ok') throw new Error('expected ok');
		expect(rotated.tokens.accessToken).not.toBe(initial.accessToken);
		expect(rotated.tokens.refreshToken).not.toBe(initial.refreshToken);

		// Old access token stops working immediately after rotation.
		expect(await authenticateMobileAccessToken(db, initial.accessToken, t1)).toBeNull();
		// New access token works.
		expect((await authenticateMobileAccessToken(db, rotated.tokens.accessToken, t1))?.user.id).toBe('u1');

		// Replaying the already-used refresh token triggers reuse detection and revokes the session.
		const replay = await refreshMobileSession(db, initial.refreshToken, new Date(t1.getTime() + 1000));
		expect(replay.status).toBe('reuse_detected');

		// Even the freshly minted tokens are now revoked.
		expect(await authenticateMobileAccessToken(db, rotated.tokens.accessToken, new Date(t1.getTime() + 2000))).toBeNull();
		expect((await refreshMobileSession(db, rotated.tokens.refreshToken, new Date(t1.getTime() + 2000))).status).toBe('invalid');
	});

	it('updates push tokens and revokes devices per user', async () => {
		const db = memoryAuthDb();
		await db.prepare("INSERT INTO user (id, name, email) VALUES ('u1', 'Alice', 'alice@example.com')").run();
		await db.prepare("INSERT INTO user (id, name, email) VALUES ('u2', 'Bob', 'bob@example.com')").run();

		const t0 = new Date('2026-12-09T12:00:00Z');
		const pairing = await createPairing(db, 'u1', 'https://demo.example', t0);
		const session = (await exchangePairing(db, { code: pairing.code, deviceName: 'iPad', platform: 'ios' }, t0))!;

		const updated = await updateMobilePushToken(db, 'u1', session.device.id, {
			pushToken: 'fcm_device_token_abc',
			pushPrefs: { orders: false }
		});
		expect(updated?.pushEnabled).toBe(true);
		expect(updated?.pushPrefs.orders).toBe(false);
		expect(updated?.pushPrefs.forms).toBe(true);

		expect(await listMobileDevices(db, 'u1')).toHaveLength(1);
		// Another user cannot revoke Alice's device.
		expect(await revokeMobileDevice(db, 'u2', session.device.id)).toBe(false);
		expect(await revokeMobileDevice(db, 'u1', session.device.id)).toBe(true);
		expect(await listMobileDevices(db, 'u1')).toHaveLength(0);
	});
});
