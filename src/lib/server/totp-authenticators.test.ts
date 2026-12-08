import { readFileSync } from 'node:fs';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import { symmetricDecrypt, symmetricEncrypt } from 'better-auth/crypto';
import { describe, expect, it } from 'vitest';
import type { D1Like } from '#lib/db/d1-adapter.js';
import { generateTotpCode } from './totp-rotation.js';
import {
	confirmAddAuthenticator,
	listTotpAuthenticators,
	matchAndSyncTotpAuthenticator,
	nameInitialAuthenticator,
	normalizeAuthenticatorName,
	removeTotpAuthenticator,
	renameTotpAuthenticator,
	startAddAuthenticator
} from './totp-authenticators.js';

const SECRET_KEY = '0123456789abcdef0123456789abcdef';

function memoryAuthDb(): D1Like {
	const raw = new DatabaseSync(':memory:');
	raw.exec(readFileSync('migrations/0000_auth.sql', 'utf8'));
	raw.exec(readFileSync('migrations/0002_two_factor.sql', 'utf8'));
	raw.exec(readFileSync('migrations/0008_two_factor_lockout.sql', 'utf8'));
	raw.exec(readFileSync('migrations/0058_totp_authenticators.sql', 'utf8'));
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

describe('totp-authenticators', () => {
	it('normalise et borne le nom des applications', () => {
		expect(normalizeAuthenticatorName('  1Password \n  Pro  ')).toBe('1Password Pro');
		expect(normalizeAuthenticatorName('   ')).toBe('');
		expect(normalizeAuthenticatorName('a'.repeat(100)).length).toBe(60);
	});

	it('reprend automatiquement un ancien compte twoFactor et permet de le nommer', async () => {
		const db = memoryAuthDb();
		const enc = await symmetricEncrypt({ key: SECRET_KEY, data: 'legacy-secret-value-1234567890' });
		await db.prepare("INSERT INTO user (id, name, email, twoFactorEnabled) VALUES ('u1', 'Alice', 'alice@example.com', 1)").run();
		await db.prepare("INSERT INTO twoFactor (id, userId, secret, verified) VALUES ('tf1', 'u1', ?, 1)").bind(enc).run();

		const initial = await listTotpAuthenticators(db, 'u1');
		expect(initial).toHaveLength(1);
		expect(initial[0].id).toBe('legacy-tf1');
		expect(initial[0].name).toBe('');

		const named = await nameInitialAuthenticator(db, 'u1', '1Password');
		expect(named?.name).toBe('1Password');

		const after = await listTotpAuthenticators(db, 'u1');
		expect(after[0].name).toBe('1Password');
	});

	it('permet d’ajouter plusieurs applications nommées, de valider avec chacune et de supprimer sans jamais supprimer la dernière', async () => {
		const db = memoryAuthDb();
		const secret1 = 'secret-one-for-1password-123456';
		const enc1 = await symmetricEncrypt({ key: SECRET_KEY, data: secret1 });
		await db.prepare("INSERT INTO user (id, name, email, twoFactorEnabled) VALUES ('u1', 'Alice', 'alice@example.com', 1)").run();
		await db.prepare("INSERT INTO twoFactor (id, userId, secret, verified) VALUES ('tf1', 'u1', ?, 1)").bind(enc1).run();
		const initialAt = new Date('2026-12-08T15:00:00Z');
		await nameInitialAuthenticator(db, 'u1', '1Password', initialAt);

		const now = new Date('2026-12-08T16:00:00Z');
		// Impossible de supprimer la dernière application active.
		expect(await removeTotpAuthenticator(db, 'u1', 'legacy-tf1')).toBe('last_authenticator');

		// Ajout d'une deuxième application en flux direct : QR généré immédiatement, nom fourni à la confirmation.
		const started = await startAddAuthenticator(db, SECRET_KEY, 'u1', 'alice@example.com', undefined, now);
		expect(started.status).toBe('ok');

		const pending = await db
			.prepare("SELECT value FROM verification WHERE identifier = 'totp-add:u1'")
			.first<{ value: string }>();
		const pendingPayload = JSON.parse(pending!.value) as { name: string; secret: string };
		const secret2 = await symmetricDecrypt({ key: SECRET_KEY, data: pendingPayload.secret });

		// Sans nom : refusé.
		expect(await confirmAddAuthenticator(db, SECRET_KEY, 'u1', '000000', '', now)).toEqual({ status: 'invalid_name' });

		// Mauvais code refusé.
		expect(await confirmAddAuthenticator(db, SECRET_KEY, 'u1', '000000', 'Google Authenticator', now)).toEqual({ status: 'invalid_code' });

		// Bon code + nom accepté.
		const code2 = await generateTotpCode(secret2, now.getTime());
		const confirmed = await confirmAddAuthenticator(db, SECRET_KEY, 'u1', code2, 'Google Authenticator', now);
		expect(confirmed.status).toBe('ok');

		const list = await listTotpAuthenticators(db, 'u1');
		expect(list.map((entry) => entry.name)).toEqual(['1Password', 'Google Authenticator']);

		// Un code issu de la 2e application matche, met à jour `last_used_at` et synchronise `twoFactor.secret`.
		const matched2 = await matchAndSyncTotpAuthenticator(db, SECRET_KEY, 'u1', code2, now);
		expect(matched2?.name).toBe('Google Authenticator');
		const tfAfter2 = await db.prepare("SELECT secret FROM twoFactor WHERE userId = 'u1'").first<{ secret: string }>();
		expect(tfAfter2?.secret).toBe(pendingPayload.secret);

		// Un code issu de la 1re application matche toujours aussi.
		const code1 = await generateTotpCode(secret1, now.getTime());
		const matched1 = await matchAndSyncTotpAuthenticator(db, SECRET_KEY, 'u1', code1, now);
		expect(matched1?.name).toBe('1Password');
		const tfAfter1 = await db.prepare("SELECT secret FROM twoFactor WHERE userId = 'u1'").first<{ secret: string }>();
		expect(tfAfter1?.secret).toBe(enc1);

		// Renommage de la 2e application.
		const googleId = list[1].id;
		expect(await renameTotpAuthenticator(db, 'u1', googleId, 'iPhone Pro')).toBe('ok');
		expect((await listTotpAuthenticators(db, 'u1'))[1].name).toBe('iPhone Pro');

		// Suppression de la 1re application : autorisée car il en reste une, et `twoFactor.secret` bascule sur la restante.
		expect(await removeTotpAuthenticator(db, 'u1', 'legacy-tf1')).toBe('ok');
		const remaining = await listTotpAuthenticators(db, 'u1');
		expect(remaining).toHaveLength(1);
		expect(remaining[0].name).toBe('iPhone Pro');
		const tfFinal = await db.prepare("SELECT secret FROM twoFactor WHERE userId = 'u1'").first<{ secret: string }>();
		expect(tfFinal?.secret).toBe(pendingPayload.secret);

		// Désormais dernière application -> suppression refusée.
		expect(await removeTotpAuthenticator(db, 'u1', googleId)).toBe('last_authenticator');
	});
});
