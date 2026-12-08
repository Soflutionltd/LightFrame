/**
 * LIGHTFRAME — Hachage des mots de passe, quel que soit le moteur d'exécution.
 *
 * Better Auth hache avec `scrypt` de `node:crypto`. Cloudflare Workers le fournit ; celld (LightFrame
 * auto-hébergé sur un serveur) ne l'implémente pas et lève ERR_METHOD_NOT_IMPLEMENTED. On garde
 * alors exactement le même calcul en JavaScript pur (@noble/hashes) : mêmes paramètres, même format
 * `sel:clé`, donc un compte créé sur l'un se connecte sur l'autre. Sur Cloudflare rien ne change :
 * le calcul natif reste utilisé, le calcul en JavaScript coûterait bien plus de temps processeur.
 */
import { constantTimeEqual, hashPassword as nativeHash, verifyPassword as nativeVerify } from 'better-auth/crypto';
import { scryptAsync } from '@noble/hashes/scrypt.js';

/** Paramètres de Better Auth (@better-auth/utils/password) : à garder identiques. */
const SCRYPT = { N: 16384, r: 16, p: 1, dkLen: 64 } as const;

/** Vrai une fois que le moteur a montré qu'il n'a pas `scrypt`. */
let nativeMissing = false;

function isMissingScrypt(err: unknown): boolean {
	return typeof err === 'object' && err !== null && (err as { code?: unknown }).code === 'ERR_METHOD_NOT_IMPLEMENTED';
}

function toHex(bytes: Uint8Array): string {
	return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

async function deriveKey(password: string, salt: string): Promise<string> {
	return toHex(await scryptAsync(password.normalize('NFKC'), salt, SCRYPT));
}

/** Même format que Better Auth : sel de 16 octets en hexadécimal, `:`, clé dérivée en hexadécimal. */
export async function portableHash(password: string): Promise<string> {
	const salt = toHex(crypto.getRandomValues(new Uint8Array(16)));
	return `${salt}:${await deriveKey(password, salt)}`;
}

export async function portableVerify({ hash, password }: { hash: string; password: string }): Promise<boolean> {
	const [salt, key] = hash.split(':');
	if (!salt || !key) throw new Error('Empreinte de mot de passe invalide.');
	return constantTimeEqual(await deriveKey(password, salt), key);
}

/** À passer à `emailAndPassword.password.hash`. */
export async function hashPassword(password: string): Promise<string> {
	if (nativeMissing) return portableHash(password);
	try {
		return await nativeHash(password);
	} catch (err) {
		if (!isMissingScrypt(err)) throw err;
		nativeMissing = true;
		return portableHash(password);
	}
}

/** À passer à `emailAndPassword.password.verify`. */
export async function verifyPassword(data: { hash: string; password: string }): Promise<boolean> {
	if (nativeMissing) return portableVerify(data);
	try {
		return await nativeVerify(data);
	} catch (err) {
		if (!isMissingScrypt(err)) throw err;
		nativeMissing = true;
		return portableVerify(data);
	}
}
