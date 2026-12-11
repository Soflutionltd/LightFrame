import { describe, expect, it } from 'vitest';
import { signLinkedAssertion, verifyLinkedAssertion } from './linked-assertion.js';

const SECRET = 'test-better-auth-secret-value-0123456789';

describe('linked-assertion HMAC tokens', () => {
	it('signs and verifies a valid short-lived assertion', async () => {
		const now = 1_760_000_000_000;
		const token = await signLinkedAssertion(
			{ userId: 'user-1', email: 'owner@example.com', siteId: 'site-a', clientId: 'claude-mcp' },
			SECRET,
			{ ttlSeconds: 30, nowMs: now }
		);

		const verified = await verifyLinkedAssertion(token, SECRET, now + 10_000);
		expect(verified).toEqual({
			v: 1,
			sub: 'user-1',
			email: 'owner@example.com',
			siteId: 'site-a',
			clientId: 'claude-mcp',
			iat: 1_760_000_000,
			exp: 1_760_000_030
		});
	});

	it('rejects expired assertions, tampered payloads, and wrong secrets', async () => {
		const now = 1_760_000_000_000;
		const token = await signLinkedAssertion(
			{ userId: 'user-1', email: null, siteId: 'site-a', clientId: 'claude-mcp' },
			SECRET,
			{ ttlSeconds: 15, nowMs: now }
		);

		// Expired
		expect(await verifyLinkedAssertion(token, SECRET, now + 20_000)).toBeNull();
		// Wrong secret
		expect(await verifyLinkedAssertion(token, 'another-secret', now + 1_000)).toBeNull();
		// Tampered signature
		const tamperedSig = `${token.slice(0, -1)}${token.endsWith('a') ? 'b' : 'a'}`;
		expect(await verifyLinkedAssertion(tamperedSig, SECRET, now + 1_000)).toBeNull();
		// Malformed
		expect(await verifyLinkedAssertion('not-a-token', SECRET, now + 1_000)).toBeNull();
		expect(await verifyLinkedAssertion('', SECRET, now + 1_000)).toBeNull();
	});
});
