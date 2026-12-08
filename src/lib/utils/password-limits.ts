/**
 * LIGHTFRAME — Règles d'un nouveau mot de passe, partagées par les formulaires (liste cochée en direct)
 * et le serveur (refus) : au moins MIN_PASSWORD caractères, dont une minuscule, une majuscule, un chiffre
 * et un caractère spécial. Les lettres accentuées comptent comme lettres. Un mot de passe déjà enregistré
 * n'est pas concerné : seuls les mots de passe choisis à partir de maintenant le sont.
 */
import { m } from '#lib/paraglide/messages.js';

export const MIN_PASSWORD = 8;
export const MAX_PASSWORD = 128;
/** Code d'erreur renvoyé par l'authentification pour un mot de passe qui ne suit pas les règles. */
export const WEAK_PASSWORD_CODE = 'PASSWORD_TOO_WEAK';

export type PasswordRule = 'length' | 'lower' | 'upper' | 'digit' | 'special';

export const PASSWORD_RULES: readonly PasswordRule[] = ['length', 'lower', 'upper', 'digit', 'special'];

const RULE_TESTS: Record<PasswordRule, (password: string) => boolean> = {
	length: (password) => password.length >= MIN_PASSWORD,
	lower: (password) => /\p{Ll}/u.test(password),
	upper: (password) => /\p{Lu}/u.test(password),
	digit: (password) => /\p{Nd}/u.test(password),
	// Tout ce qui n'est ni une lettre ni un chiffre : ponctuation, symbole, espace.
	special: (password) => /[^\p{L}\p{N}]/u.test(password)
};

export function passwordRuleMet(rule: PasswordRule, password: string): boolean {
	return RULE_TESTS[rule](password);
}

/** Vrai si le mot de passe respecte toutes les règles et ne dépasse pas MAX_PASSWORD. */
export function isStrongPassword(password: string): boolean {
	return password.length <= MAX_PASSWORD && PASSWORD_RULES.every((rule) => RULE_TESTS[rule](password));
}

/** Refus d'un nouveau mot de passe, dans la langue de la requête, sinon null. */
export function newPasswordError(password: string): string | null {
	if (password.length > MAX_PASSWORD) return m.auth_err_password_length({ min: MIN_PASSWORD, max: MAX_PASSWORD });
	if (!isStrongPassword(password)) return m.auth_err_password_rules({ min: MIN_PASSWORD });
	return null;
}
