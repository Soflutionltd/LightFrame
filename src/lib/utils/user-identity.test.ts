import { describe, expect, it } from 'vitest';
import {
	isEmailIdentifier,
	isValidUsername,
	MAX_NAME_PART,
	MAX_USERNAME,
	MIN_USERNAME,
	normalizeUsername,
	validateUserIdentity
} from './user-identity.js';

describe('user-identity', () => {
	it('accepts valid usernames and normalizes them to lowercase', () => {
		expect(isValidUsername('MonCompte')).toBe(true);
		expect(isValidUsername('user_01.demo-2')).toBe(true);
		expect(normalizeUsername('  MonCompte  ')).toBe('moncompte');
	});

	it('rejects too short, too long, or invalid characters in usernames', () => {
		expect(isValidUsername('ab')).toBe(false);
		expect(isValidUsername('a'.repeat(MAX_USERNAME + 1))).toBe(false);
		expect(isValidUsername('avec espace')).toBe(false);
		expect(isValidUsername('user@example.com')).toBe(false);
		expect(isValidUsername('héllo')).toBe(false);
	});

	it('distinguishes email addresses from usernames on login', () => {
		expect(isEmailIdentifier('alice@example.com')).toBe(true);
		expect(isEmailIdentifier('MonCompte')).toBe(false);
	});

	it('validates complete identity and builds fullName', () => {
		const res = validateUserIdentity({
			username: '  StudioDemo  ',
			firstName: '  Camille ',
			lastName: ' Laurent  '
		});
		expect(res).toEqual({
			ok: true,
			value: {
				username: 'studiodemo',
				displayUsername: 'StudioDemo',
				firstName: 'Camille',
				lastName: 'Laurent',
				fullName: 'Camille Laurent'
			}
		});
	});

	it('rejects missing or out-of-range identity fields', () => {
		expect(validateUserIdentity({ username: '', firstName: 'Camille', lastName: 'Laurent' }).ok).toBe(false);
		expect(validateUserIdentity({ username: 'a'.repeat(MIN_USERNAME - 1), firstName: 'Camille', lastName: 'Laurent' }).ok).toBe(false);
		expect(validateUserIdentity({ username: 'StudioDemo', firstName: '', lastName: 'Laurent' }).ok).toBe(false);
		expect(validateUserIdentity({ username: 'StudioDemo', firstName: 'Camille', lastName: '' }).ok).toBe(false);
		expect(validateUserIdentity({ username: 'StudioDemo', firstName: 'a'.repeat(MAX_NAME_PART + 1), lastName: 'Laurent' }).ok).toBe(false);
		expect(validateUserIdentity({ username: 'StudioDemo', firstName: 'Camille', lastName: 'b'.repeat(MAX_NAME_PART + 1) }).ok).toBe(false);
	});
});
