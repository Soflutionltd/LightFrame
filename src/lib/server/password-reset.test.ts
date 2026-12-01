import { readFileSync } from 'node:fs';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import { describe, expect, it } from 'vitest';
import type { D1Like } from '#lib/db/d1-adapter.js';
import { normalizeEmail, resetLink, resetRequestsExceeded, resetTokenEmail } from './password-reset.js';

function memoryD1(): { db: D1Like; raw: DatabaseSync } {
	const raw = new DatabaseSync(':memory:');
	raw.exec(readFileSync('migrations/0000_auth.sql', 'utf8'));
	const db = {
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
	return { db, raw };
}

const NOW = Date.parse('2026-10-30T15:00:00.000Z');
const minutesAgo = (minutes: number) => new Date(NOW - minutes * 60_000).toISOString();

describe('normalizeEmail', () => {
	it('nettoie une adresse valide et refuse le reste', () => {
		expect(normalizeEmail('  Contact@Soflution.com ')).toBe('contact@soflution.com');
		expect(normalizeEmail('pas-une-adresse')).toBeNull();
		expect(normalizeEmail(null)).toBeNull();
		expect(normalizeEmail(`${'a'.repeat(250)}@x.fr`)).toBeNull();
	});
});

describe('resetLink', () => {
	it('mène à la page de réinitialisation avec le jeton', () => {
		const url = `https://site.test/api/auth/reset-password/abc?callbackURL=${encodeURIComponent('https://site.test/reset-password')}`;
		expect(resetLink(url, 'abc')).toBe('https://site.test/reset-password?token=abc');
	});

	it("refuse un lien sans adresse de retour absolue", () => {
		expect(() => resetLink('/api/auth/reset-password/abc?callbackURL=%2Freset-password', 'abc')).toThrow();
		expect(() => resetLink('/api/auth/reset-password/abc', 'abc')).toThrow();
	});
});

describe('resetRequestsExceeded', () => {
	it('bloque au troisième lien envoyé en 15 minutes, pas avant', async () => {
		const { db, raw } = memoryD1();
		raw.exec(`INSERT INTO user (id, email) VALUES ('u1', 'contact@soflution.com')`);
		const add = (id: string, createdAt: string) =>
			raw
				.prepare(`INSERT INTO verification (id, identifier, value, expiresAt, createdAt) VALUES (?, ?, 'u1', ?, ?)`)
				.run(id, `reset-password:${id}`, minutesAgo(-30), createdAt);

		add('old', minutesAgo(40));
		add('t1', minutesAgo(10));
		add('t2', minutesAgo(5));
		expect(await resetRequestsExceeded(db, 'contact@soflution.com', NOW)).toBe(false);

		add('t3', minutesAgo(1));
		expect(await resetRequestsExceeded(db, 'contact@soflution.com', NOW)).toBe(true);
		expect(await resetRequestsExceeded(db, 'autre@soflution.com', NOW)).toBe(false);
	});
});

describe('resetTokenEmail', () => {
	it('donne le compte pour un jeton en cours, rien sinon', async () => {
		const { db, raw } = memoryD1();
		raw.exec(`INSERT INTO user (id, email) VALUES ('u1', 'contact@soflution.com')`);
		const add = (token: string, expiresAt: string) =>
			raw
				.prepare(`INSERT INTO verification (id, identifier, value, expiresAt) VALUES (?, ?, 'u1', ?)`)
				.run(token, `reset-password:${token}`, expiresAt);
		add('AbCdEfGhIjKlMnOpQrStUvWx', minutesAgo(-10));
		add('ExpiredTokenAbCdEfGhIjKl', minutesAgo(1));

		expect(await resetTokenEmail(db, 'AbCdEfGhIjKlMnOpQrStUvWx', NOW)).toBe('contact@soflution.com');
		expect(await resetTokenEmail(db, 'ExpiredTokenAbCdEfGhIjKl', NOW)).toBeNull();
		expect(await resetTokenEmail(db, 'UnknownTokenAbCdEfGhIjKl', NOW)).toBeNull();
		expect(await resetTokenEmail(db, "x' OR 1=1 --", NOW)).toBeNull();
	});
});
