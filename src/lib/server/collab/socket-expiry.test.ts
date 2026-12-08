import { describe, expect, it } from 'vitest';
import { SOCKET_SILENT_MS, SWEEP_MIN_GAP_MS, SocketExpiry, acceptedAt, acceptedTag } from './socket-expiry';

const socket = (name: string) => ({ name });

describe('SocketExpiry', () => {
	it('closes a socket silent for the whole delay, keeps the others', () => {
		const expiry = new SocketExpiry<{ name: string }>();
		const quiet = socket('quiet');
		const chatty = socket('chatty');
		expiry.touch(quiet, 0);
		expiry.touch(chatty, 0);
		expiry.touch(chatty, 60_000);
		const { expired, nextAt } = expiry.sweep([quiet, chatty], SOCKET_SILENT_MS, () => null);
		expect(expired).toEqual([quiet]);
		expect(nextAt).toBe(60_000 + SOCKET_SILENT_MS);
	});

	it('counts the client ping answered by Cloudflare while the room slept', () => {
		const expiry = new SocketExpiry<{ name: string }>();
		const alive = socket('alive');
		const dead = socket('dead');
		const pings = new Map([[alive, 80_000], [dead, 1_000]]);
		const now = 100_000;
		const { expired } = expiry.sweep([alive, dead], now, (ws) => pings.get(ws) ?? null);
		expect(expired).toEqual([dead]);
	});

	it('gives a socket it knows nothing about a full delay from now', () => {
		const expiry = new SocketExpiry<{ name: string }>();
		const unknown = socket('unknown');
		const first = expiry.sweep([unknown], 500_000, () => null);
		expect(first.expired).toEqual([]);
		expect(first.nextAt).toBe(500_000 + SOCKET_SILENT_MS);
		const second = expiry.sweep([unknown], 500_000 + SOCKET_SILENT_MS, () => null);
		expect(second.expired).toEqual([unknown]);
		expect(second.nextAt).toBeNull();
	});

	it('never plans the next check sooner than the minimal gap', () => {
		const expiry = new SocketExpiry<{ name: string }>();
		const old = socket('old');
		expiry.touch(old, 0);
		const now = SOCKET_SILENT_MS - 1;
		const { expired, nextAt } = expiry.sweep([old], now, () => null);
		expect(expired).toEqual([]);
		expect(nextAt).toBe(now + SWEEP_MIN_GAP_MS);
	});

	it('forgets a closed socket', () => {
		const expiry = new SocketExpiry<{ name: string }>();
		const gone = socket('gone');
		expiry.touch(gone, 0);
		expiry.forget(gone);
		expect(expiry.sweep([gone], 10, () => null).expired).toEqual([]);
	});

	it('closes a socket that never pinged after the room slept, from its arrival tag', () => {
		const dead = socket('dead');
		const tags = [acceptedTag(1_000)];
		// Nouvelle instance : la mémoire de la salle a été perdue en hibernant.
		const afterSleep = new SocketExpiry<{ name: string }>();
		const { expired } = afterSleep.sweep([dead], 1_000 + SOCKET_SILENT_MS, () => acceptedAt(tags));
		expect(expired).toEqual([dead]);
	});

	it('reads the arrival tag among others', () => {
		expect(acceptedAt(['site', acceptedTag(42)])).toBe(42);
		expect(acceptedAt(['site'])).toBeNull();
		expect(acceptedAt(['at:nope'])).toBeNull();
	});
});
