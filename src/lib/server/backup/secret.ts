/**
 * LIGHTFRAME — Chiffrement de la clé secrète du stockage externe.
 *
 * AES-GCM, clé dérivée du secret de l'instance (HKDF) : la base seule ne suffit pas à lire la clé.
 * Changer le secret de l'instance rend la clé illisible ; elle est alors à saisir de nouveau.
 */

import { BackupError } from './errors.js';

const encoder = new TextEncoder();
const VERSION = 'v1';

async function derivedKey(instanceSecret: string, purpose: string): Promise<CryptoKey> {
	if (instanceSecret.length < 32) {
		throw new BackupError('no_secret');
	}
	const material = await crypto.subtle.importKey('raw', encoder.encode(instanceSecret), 'HKDF', false, ['deriveKey']);
	return crypto.subtle.deriveKey(
		{ name: 'HKDF', hash: 'SHA-256', salt: encoder.encode('lightframe-backup'), info: encoder.encode(purpose) },
		material,
		{ name: 'AES-GCM', length: 256 },
		false,
		['encrypt', 'decrypt']
	);
}

const toBase64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes));
const fromBase64 = (text: string) => Uint8Array.from(atob(text), (char) => char.charCodeAt(0));

/** `purpose` sépare les clés : une valeur chiffrée pour un usage ne se déchiffre pas pour un autre. */
export async function encryptSecret(plain: string, instanceSecret: string, purpose = 's3-secret'): Promise<string> {
	const iv = crypto.getRandomValues(new Uint8Array(12));
	const cipher = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await derivedKey(instanceSecret, purpose), encoder.encode(plain));
	return `${VERSION}.${toBase64(iv)}.${toBase64(new Uint8Array(cipher))}`;
}

export async function decryptSecret(stored: string, instanceSecret: string, purpose = 's3-secret'): Promise<string> {
	const [version, iv, cipher] = stored.split('.');
	if (version !== VERSION || !iv || !cipher) throw new BackupError('secret_unreadable');
	try {
		const plain = await crypto.subtle.decrypt(
			{ name: 'AES-GCM', iv: fromBase64(iv) },
			await derivedKey(instanceSecret, purpose),
			fromBase64(cipher)
		);
		return new TextDecoder().decode(plain);
	} catch {
		throw new BackupError('secret_unreadable');
	}
}
