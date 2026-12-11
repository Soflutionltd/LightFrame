/**
 * LIGHTFRAME — Règles d'identité d'un compte (identifiant, prénom, nom) et détection
 * du mode de connexion (identifiant ou adresse e-mail).
 */
import { m } from '#lib/paraglide/messages.js';

export const MIN_USERNAME = 3;
export const MAX_USERNAME = 30;
export const MAX_NAME_PART = 50;

/** Lettres ASCII, chiffres, points, tirets et underscores (jamais d'espace ni `@`). */
export const USERNAME_PATTERN = /^[a-zA-Z0-9._-]+$/;

export function isValidUsername(raw: string): boolean {
	const value = raw.trim();
	return value.length >= MIN_USERNAME && value.length <= MAX_USERNAME && USERNAME_PATTERN.test(value);
}

/** Normalise un identifiant pour la comparaison et le stockage unique (insensible à la casse). */
export function normalizeUsername(raw: string): string {
	return raw.trim().toLowerCase();
}

/** Vrai quand l'identifiant saisi à la connexion est une adresse e-mail (contient `@`). */
export function isEmailIdentifier(raw: string): boolean {
	return raw.trim().includes('@');
}

export interface ValidatedUserIdentity {
	username: string;
	displayUsername: string;
	firstName: string;
	lastName: string;
	fullName: string;
}

export type UserIdentityResult =
	| { ok: true; value: ValidatedUserIdentity }
	| { ok: false; message: string };

/** Valide les trois champs obligatoires d'identité lors d'une création de compte. */
export function validateUserIdentity(input: {
	username: unknown;
	firstName: unknown;
	lastName: unknown;
}): UserIdentityResult {
	const displayUsername = String(input.username ?? '').trim();
	const firstName = String(input.firstName ?? '').trim();
	const lastName = String(input.lastName ?? '').trim();

	if (!displayUsername) {
		return { ok: false, message: m.auth_err_username_required() };
	}
	if (!isValidUsername(displayUsername)) {
		return { ok: false, message: m.auth_err_username_invalid({ min: MIN_USERNAME, max: MAX_USERNAME }) };
	}
	if (!firstName || firstName.length > MAX_NAME_PART) {
		return { ok: false, message: m.auth_err_first_name_required({ max: MAX_NAME_PART }) };
	}
	if (!lastName || lastName.length > MAX_NAME_PART) {
		return { ok: false, message: m.auth_err_last_name_required({ max: MAX_NAME_PART }) };
	}

	return {
		ok: true,
		value: {
			username: normalizeUsername(displayUsername),
			displayUsername,
			firstName,
			lastName,
			fullName: `${firstName} ${lastName}`
		}
	};
}
