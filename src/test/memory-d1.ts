import { readFileSync } from 'node:fs';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import type { D1Like } from '#lib/db/d1-adapter.js';

/** D1 en mémoire (SQLite de Node) avec les migrations demandées, pour les tests. */
type MemoryD1 = D1Like & { raw: DatabaseSync; batch(statements: unknown[]): Promise<unknown> };

export function memoryD1(migrations: string[]): MemoryD1 {
	const raw = new DatabaseSync(':memory:');
	for (const file of migrations) raw.exec(readFileSync(`migrations/${file}`, 'utf8'));
	return {
		raw,
		prepare(query: string) {
			const statement = (values: unknown[]) => ({
				bind: (...next: unknown[]) => statement(next),
				first: async <T>() => (raw.prepare(query).get(...(values as SQLInputValue[])) as T | undefined) ?? null,
				all: async <T>() => ({ results: raw.prepare(query).all(...(values as SQLInputValue[])) as T[] }),
				run: async () => raw.prepare(query).run(...(values as SQLInputValue[]))
			});
			return statement([]);
		},
		/** Comme D1 : toutes les écritures passent, ou aucune. */
		async batch(statements: unknown[]) {
			raw.exec('BEGIN');
			try {
				const results = [];
				for (const entry of statements as Array<{ run(): Promise<unknown> }>) results.push(await entry.run());
				raw.exec('COMMIT');
				return results;
			} catch (cause) {
				raw.exec('ROLLBACK');
				throw cause;
			}
		}
	} as MemoryD1;
}
