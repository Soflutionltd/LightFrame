import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { D1Like } from '#lib/db/d1-adapter.js';
import {
	clearResolvedSiteErrors,
	countOpenSiteErrors,
	listSiteErrors,
	recordSiteError,
	redactErrorText,
	resolveSiteError
} from './site-errors.js';

function createSqliteD1(): D1Like {
	const db = new DatabaseSync(':memory:');
	db.exec(readFileSync('migrations/0069_site_errors.sql', 'utf8'));
	return {
		prepare(sql: string) {
			const stmt = db.prepare(sql);
			let bound: unknown[] = [];
			const api = {
				bind(...values: unknown[]) {
					bound = values;
					return api;
				},
				async first<T = unknown>() {
					return (stmt.get(...(bound as never[])) as T | undefined) ?? null;
				},
				async all<T = unknown>() {
					return { results: stmt.all(...(bound as never[])) as T[] };
				},
				async run() {
					const res = stmt.run(...(bound as never[]));
					return { meta: { changes: Number(res.changes) } };
				}
			};
			return api;
		}
	};
}

describe('site-errors journal', () => {
	it('redacts secrets and bearer tokens before storage', () => {
		const cleaned = redactErrorText('Failed with Bearer eyJhbGciOiJIUzI1NiJ9.abc and ghp_1234567890abcdef', 300);
		expect(cleaned).not.toContain('eyJhbGciOiJIUzI1NiJ9');
		expect(cleaned).not.toContain('ghp_1234567890abcdef');
		expect(cleaned).toContain('[REDACTED]');
	});

	it('deduplicates repeated errors, reopens on recurrence, and resolves cleanly', async () => {
		const d1 = createSqliteD1();
		const first = await recordSiteError(d1, {
			siteId: 'site-1',
			source: 'server',
			statusCode: 500,
			path: '/questionnaire?step=2',
			message: 'TypeError: Cannot read properties of undefined for item 123456',
			stack: 'TypeError: boom\n    at route.ts:42'
		});
		expect(first?.occurrences).toBe(1);
		expect(first?.path).toBe('/questionnaire');

		const second = await recordSiteError(d1, {
			siteId: 'site-1',
			source: 'server',
			statusCode: 500,
			path: '/questionnaire',
			message: 'TypeError: Cannot read properties of undefined for item 987654'
		});
		expect(second?.occurrences).toBe(2);
		expect(await countOpenSiteErrors(d1, 'site-1')).toBe(1);

		const resolved = await resolveSiteError(d1, 'site-1', second!.id);
		expect(resolved).toBe(true);
		expect(await countOpenSiteErrors(d1, 'site-1')).toBe(0);
		expect(await listSiteErrors(d1, 'site-1')).toHaveLength(0);
		expect(await listSiteErrors(d1, 'site-1', { includeResolved: true })).toHaveLength(1);

		// Same error recurring reopens it automatically
		const third = await recordSiteError(d1, {
			siteId: 'site-1',
			source: 'server',
			path: '/questionnaire',
			message: 'TypeError: Cannot read properties of undefined for item 555555'
		});
		expect(third?.occurrences).toBe(3);
		expect(third?.resolvedAt).toBeNull();

		await resolveSiteError(d1, 'site-1', third!.id);
		await clearResolvedSiteErrors(d1, 'site-1');
		expect(await listSiteErrors(d1, 'site-1', { includeResolved: true })).toHaveLength(0);
	});
});
