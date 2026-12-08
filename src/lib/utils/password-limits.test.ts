import { describe, expect, it } from 'vitest';
import { m } from '#lib/paraglide/messages.js';
import { isStrongPassword, newPasswordError, passwordRuleMet } from './password-limits';

describe('règles d’un nouveau mot de passe', () => {
	it('coche chaque règle séparément', () => {
		expect(passwordRuleMet('length', 'Abcdef1!')).toBe(true);
		expect(passwordRuleMet('length', 'Abcde1!')).toBe(false);
		expect(passwordRuleMet('lower', 'ABC1!')).toBe(false);
		expect(passwordRuleMet('upper', 'abc1!')).toBe(false);
		expect(passwordRuleMet('digit', 'Abc!')).toBe(false);
		expect(passwordRuleMet('special', 'Abc1')).toBe(false);
		expect(passwordRuleMet('special', 'Abc 1')).toBe(true);
	});

	it('compte les lettres accentuées comme des lettres, pas comme des caractères spéciaux', () => {
		expect(passwordRuleMet('upper', 'école1!É')).toBe(true);
		expect(passwordRuleMet('special', 'Élégance2026')).toBe(false);
		expect(isStrongPassword('Élégance-2026')).toBe(true);
	});

	it('refuse un mot de passe faible ou trop long avec un message clair', () => {
		expect(newPasswordError('motdepasse')).toBe(m.auth_err_password_rules({ min: 8 }));
		expect(newPasswordError(`Aa1!${'x'.repeat(125)}`)).toBe(m.auth_err_password_length({ min: 8, max: 128 }));
		expect(newPasswordError('Soleil-du-Sud-7')).toBeNull();
	});
});
