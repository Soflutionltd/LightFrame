import { afterEach, describe, expect, it } from 'vitest';
import { memoryD1 } from '../../test/memory-d1';
import {
	computeSetupStep,
	configuredSetupToken,
	extractSetupTokenFromCookieHeader,
	hasAnyUser,
	isFirstRunCompleted,
	isSetupTokenAuthorized,
	markFirstRunCompleted,
	resetFirstRunCache,
	SETUP_TOKEN_COOKIE,
	shouldRedirectToFirstRunSetup,
	timingSafeEqualStrings
} from './first-run.js';

describe('first-run setup helpers', () => {
	afterEach(() => {
		resetFirstRunCache();
	});

	it('detects empty user table and caches once a user exists', async () => {
		const db = memoryD1(['0000_auth.sql', '0006_instance_settings.sql']);
		expect(await hasAnyUser(db, { useCache: true })).toBe(false);

		db.raw
			.prepare(
				`INSERT INTO user (id, name, email, emailVerified, createdAt, updatedAt)
				 VALUES ('u1', 'Owner', 'owner@example.com', 1, '2026-12-09T00:00:00Z', '2026-12-09T00:00:00Z')`
			)
			.run();
		expect(await hasAnyUser(db, { useCache: true })).toBe(true);

		expect(await isFirstRunCompleted(db)).toBe(false);
		await markFirstRunCompleted(db);
		expect(await isFirstRunCompleted(db)).toBe(true);
	});

	it('validates optional SETUP_TOKEN safely from query, header, or cookie', () => {
		expect(configuredSetupToken({})).toBeNull();
		expect(configuredSetupToken({ SETUP_TOKEN: '  secret-123  ' })).toBe('secret-123');
		expect(timingSafeEqualStrings('abc', 'abc')).toBe(true);
		expect(timingSafeEqualStrings('abc', 'abd')).toBe(false);
		expect(timingSafeEqualStrings('abc', 'abcd')).toBe(false);

		expect(isSetupTokenAuthorized({ expected: null })).toBe(true);
		expect(isSetupTokenAuthorized({ expected: 'tok-xyz', provided: 'wrong' })).toBe(false);
		expect(isSetupTokenAuthorized({ expected: 'tok-xyz', provided: 'tok-xyz' })).toBe(true);
		expect(isSetupTokenAuthorized({ expected: 'tok-xyz', header: 'tok-xyz' })).toBe(true);
		expect(isSetupTokenAuthorized({ expected: 'tok-xyz', cookie: 'tok-xyz' })).toBe(true);

		expect(extractSetupTokenFromCookieHeader(`a=1; ${SETUP_TOKEN_COOKIE}=tok-xyz; b=2`)).toBe('tok-xyz');
		expect(extractSetupTokenFromCookieHeader('a=1; b=2')).toBeNull();
	});

	it('exempts setup, auth API, OAuth and static paths from first-run redirect', () => {
		expect(shouldRedirectToFirstRunSetup('/')).toBe(true);
		expect(shouldRedirectToFirstRunSetup('/admin')).toBe(true);
		expect(shouldRedirectToFirstRunSetup('/admin/login')).toBe(true);
		expect(shouldRedirectToFirstRunSetup('/setup')).toBe(false);
		expect(shouldRedirectToFirstRunSetup('/api/auth/sign-up/email')).toBe(false);
		expect(shouldRedirectToFirstRunSetup('/oauth/resend/callback')).toBe(false);
		expect(shouldRedirectToFirstRunSetup('/_app/immutable/entry.js')).toBe(false);
		expect(shouldRedirectToFirstRunSetup('/.well-known/oauth-authorization-server')).toBe(false);
	});

	it('computes the exact wizard step from database state', () => {
		expect(computeSetupStep({ hasUsers: false, authed: false, twoFactorSatisfied: false, siteId: null, completed: false })).toBe('account');
		expect(computeSetupStep({ hasUsers: true, authed: false, twoFactorSatisfied: false, siteId: null, completed: false })).toBe('account');
		expect(computeSetupStep({ hasUsers: true, authed: true, twoFactorSatisfied: false, siteId: null, completed: false })).toBe('twofa');
		expect(computeSetupStep({ hasUsers: true, authed: true, twoFactorSatisfied: true, siteId: null, completed: false })).toBe('site');
		expect(computeSetupStep({ hasUsers: true, authed: true, twoFactorSatisfied: true, siteId: 's1', completed: false })).toBe('email');
		expect(computeSetupStep({ hasUsers: true, authed: true, twoFactorSatisfied: true, siteId: 's1', completed: false, requestedStep: 'ai' })).toBe('ai');
		expect(computeSetupStep({ hasUsers: true, authed: true, twoFactorSatisfied: true, siteId: 's1', completed: true })).toBe('done');
		expect(computeSetupStep({ hasUsers: true, authed: true, twoFactorSatisfied: true, siteId: 's1', completed: true, requestedStep: 'email' })).toBe('email');
	});
});
