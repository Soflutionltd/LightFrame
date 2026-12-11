import { readFileSync } from 'node:fs';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import { describe, expect, it } from 'vitest';
import type { D1Like } from '#lib/db/d1-adapter.js';
import {
	hasVerifiedTotp,
	invalidateVerifiedTotpCache,
	isTwoFactorSatisfied,
	stripTrustDeviceCookie
} from './two-factor-guard.js';
import {
	buildTotpUri,
	confirmTotpRotation,
	encodeBase32,
	extractManualSecret,
	generateTotpCode,
	startTotpRotation,
	verifyTotpCode
} from './totp-rotation.js';

const SECRET_KEY = '0123456789abcdef0123456789abcdef';

function memoryAuthDb(): D1Like {
	const raw = new DatabaseSync(':memory:');
	raw.exec(readFileSync('migrations/0000_auth.sql', 'utf8'));
	raw.exec(readFileSync('migrations/0002_two_factor.sql', 'utf8'));
	raw.exec(readFileSync('migrations/0008_two_factor_lockout.sql', 'utf8'));
	return {
		prepare(query: string) {
			const statement = (values: unknown[]) => ({
				bind: (...next: unknown[]) => statement(next),
				first: async <T>() => (raw.prepare(query).get(...(values as SQLInputValue[])) as T | undefined) ?? null,
				all: async <T>() => ({ results: raw.prepare(query).all(...(values as SQLInputValue[])) as T[] }),
				run: async () => raw.prepare(query).run(...(values as SQLInputValue[]))
			});
			return statement([]);
		}
	} as unknown as D1Like;
}

describe('two-factor-guard', () => {
	it('refuse un compte sans entrée twoFactor ou avec verified = 0', async () => {
		const db = memoryAuthDb();
		await db.prepare("INSERT INTO user (id, name, email, twoFactorEnabled) VALUES ('u1', 'Alice', 'a@b.fr', 1)").run();
		expect(await hasVerifiedTotp(db, 'u1')).toBe(false);
		expect(await isTwoFactorSatisfied(db, { id: 'u1', twoFactorEnabled: true })).toBe(false);

		await db.prepare("INSERT INTO twoFactor (id, userId, secret, verified) VALUES ('tf1', 'u1', 'enc', 0)").run();
		expect(await hasVerifiedTotp(db, 'u1')).toBe(false);

		await db.prepare("UPDATE twoFactor SET verified = 1 WHERE id = 'tf1'").run();
		expect(await hasVerifiedTotp(db, 'u1')).toBe(true);
		expect(await isTwoFactorSatisfied(db, { id: 'u1', twoFactorEnabled: true })).toBe(true);
	});

	it('accepte un ancien compte migré avec verified NULL mais secret présent', async () => {
		const db = memoryAuthDb();
		await db.prepare("INSERT INTO user (id, name, email, twoFactorEnabled) VALUES ('u2', 'Bob', 'c@d.fr', 1)").run();
		await db.prepare("INSERT INTO twoFactor (id, userId, secret, verified) VALUES ('tf2', 'u2', 'enc', NULL)").run();
		expect(await isTwoFactorSatisfied(db, { id: 'u2', twoFactorEnabled: true })).toBe(true);
	});

	it('met en cache un résultat positif avec useCache et relit après invalidation', async () => {
		invalidateVerifiedTotpCache();
		const db = memoryAuthDb();
		let queries = 0;
		const countedDb = {
			prepare(query: string) {
				queries += 1;
				return db.prepare(query);
			}
		} as unknown as D1Like;

		await db.prepare("INSERT INTO user (id, name, email, twoFactorEnabled) VALUES ('u-cache', 'Cara', 'c@e.fr', 1)").run();
		// Résultat négatif jamais mis en cache.
		expect(await isTwoFactorSatisfied(countedDb, { id: 'u-cache', twoFactorEnabled: true }, { useCache: true })).toBe(false);
		const afterFalse = queries;
		expect(afterFalse).toBeGreaterThan(0);

		await db.prepare("INSERT INTO twoFactor (id, userId, secret, verified) VALUES ('tfc', 'u-cache', 'enc', 1)").run();
		expect(await isTwoFactorSatisfied(countedDb, { id: 'u-cache', twoFactorEnabled: true }, { useCache: true })).toBe(true);
		const afterFirstTrue = queries;
		expect(afterFirstTrue).toBeGreaterThan(afterFalse);

		// Second appel : servi depuis le cache sans requête SQL.
		expect(await isTwoFactorSatisfied(countedDb, { id: 'u-cache', twoFactorEnabled: true }, { useCache: true })).toBe(true);
		expect(queries).toBe(afterFirstTrue);

		// Après invalidation : relecture effective de la base.
		invalidateVerifiedTotpCache('u-cache');
		expect(await isTwoFactorSatisfied(countedDb, { id: 'u-cache', twoFactorEnabled: true }, { useCache: true })).toBe(true);
		expect(queries).toBeGreaterThan(afterFirstTrue);
		invalidateVerifiedTotpCache();
	});
});

describe('totp-rotation', () => {
	it('encode Base32 et génère/vérifie un code TOTP RFC 6238', async () => {
		expect(encodeBase32(new TextEncoder().encode('12345678901234567890'))).toBe('GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ');
		// Vecteur officiel RFC 6238 pour t = 59s (counter = 1), SHA1, 6 derniers chiffres = 287082
		expect(await generateTotpCode('12345678901234567890', 59_000)).toBe('287082');
		expect(await verifyTotpCode('12345678901234567890', '287082', 59_000)).toBe(true);
		expect(await verifyTotpCode('12345678901234567890', '000000', 59_000)).toBe(false);

		const { totpURI, manualSecret } = buildTotpUri('12345678901234567890', 'alice@example.com');
		expect(extractManualSecret(totpURI)).toBe(manualSecret);
	});

	it('remplace le secret actif uniquement après confirmation du nouveau code', async () => {
		const db = memoryAuthDb();
		await db.prepare("INSERT INTO user (id, name, email, twoFactorEnabled) VALUES ('u1', 'Alice', 'alice@example.com', 1)").run();
		await db.prepare("INSERT INTO twoFactor (id, userId, secret, verified) VALUES ('tf1', 'u1', 'old-secret', 1)").run();

		const now = new Date('2026-12-08T12:00:00Z');
		const started = await startTotpRotation(db, SECRET_KEY, 'u1', 'alice@example.com', now);
		expect(started.totpURI).toContain('otpauth://totp/LightFrame');

		// L'ancien secret n'a pas bougé tant que la confirmation n'a pas réussi.
		const before = await db.prepare("SELECT secret FROM twoFactor WHERE id = 'tf1'").first<{ secret: string }>();
		expect(before?.secret).toBe('old-secret');

		// Mauvais code : refusé, ancien secret intact.
		expect(await confirmTotpRotation(db, SECRET_KEY, 'u1', '000000', now)).toBe('invalid_code');
		const afterFail = await db.prepare("SELECT secret FROM twoFactor WHERE id = 'tf1'").first<{ secret: string }>();
		expect(afterFail?.secret).toBe('old-secret');

		// Bon code : on déchiffre la valeur en attente pour calculer le code attendu.
		const pending = await db.prepare("SELECT value FROM verification WHERE identifier = 'totp-rotate:u1'").first<{ value: string }>();
		const { symmetricDecrypt } = await import('better-auth/crypto');
		const plain = await symmetricDecrypt({ key: SECRET_KEY, data: pending!.value });
		const validCode = await generateTotpCode(plain, now.getTime());

		expect(await confirmTotpRotation(db, SECRET_KEY, 'u1', validCode, now)).toBe('ok');
		const afterOk = await db.prepare("SELECT secret, verified FROM twoFactor WHERE id = 'tf1'").first<{ secret: string; verified: number }>();
		expect(afterOk?.secret).toBe(pending!.value);
		expect(afterOk?.verified).toBe(1);
	});
});

describe('stripTrustDeviceCookie', () => {
	it('retire les variantes better-auth.trust_device et __Secure-better-auth.trust_device sans toucher aux autres cookies', () => {
		expect(stripTrustDeviceCookie(null)).toBeNull();
		expect(stripTrustDeviceCookie('better-auth.trust_device=tok!id')).toBeNull();
		expect(
			stripTrustDeviceCookie('better-auth.session_token=abc; __Secure-better-auth.trust_device=tok!id; theme=dark')
		).toBe('better-auth.session_token=abc; theme=dark');
		expect(
			stripTrustDeviceCookie('better-auth.trust_device=old; __Host-better-auth.trust_device=old2; lf=1')
		).toBe('lf=1');
	});
});
