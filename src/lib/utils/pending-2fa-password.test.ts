import { afterEach, describe, expect, it } from 'vitest';
import {
	PENDING_2FA_PASSWORD_TTL_MS,
	clearPending2faPassword,
	consumePending2faPassword,
	rememberPending2faPassword
} from './pending-2fa-password.js';

describe('pending-2fa-password', () => {
	afterEach(() => {
		clearPending2faPassword();
	});

	it('returns the remembered password once and clears it immediately', () => {
		rememberPending2faPassword('S3cur3-P@ssword!', 1_000);
		expect(consumePending2faPassword(1_500)).toBe('S3cur3-P@ssword!');
		expect(consumePending2faPassword(1_501)).toBeNull();
	});

	it('expires the password after TTL', () => {
		rememberPending2faPassword('S3cur3-P@ssword!', 10_000);
		expect(consumePending2faPassword(10_000 + PENDING_2FA_PASSWORD_TTL_MS + 1)).toBeNull();
	});

	it('clears state when given an empty password or cleared explicitly', () => {
		rememberPending2faPassword('S3cur3-P@ssword!', 1_000);
		rememberPending2faPassword('', 1_001);
		expect(consumePending2faPassword(1_002)).toBeNull();

		rememberPending2faPassword('Another-P@ssword!', 2_000);
		clearPending2faPassword();
		expect(consumePending2faPassword(2_001)).toBeNull();
	});
});
