/**
 * Mesure du temps passé en base par requête, sur un vrai SQLite.
 */
import { describe, expect, it } from 'vitest';
import { memoryD1 } from '../../test/memory-d1';
import { serverTimingHeader, startTiming, timed, withTiming } from './timing.js';

const MIGRATIONS = ['0035_assistant_notebook.sql'];

describe('mesure des requêtes à la base', () => {
	it('compte les requêtes faites pendant la requête mesurée, et rend les mêmes résultats', async () => {
		const db = withTiming(memoryD1(MIGRATIONS));
		const timing = startTiming();
		const rows = await timed(timing, async () => {
			await db.prepare('INSERT INTO assistant_briefs (site_id, brief, updated_at) VALUES (?, ?, ?)').bind('site-1', 'Ton sobre.', 'now').run();
			const first = await db.prepare('SELECT brief FROM assistant_briefs WHERE site_id = ?').bind('site-1').first<{ brief: string }>();
			const { results } = await db.prepare('SELECT site_id FROM assistant_briefs').all<{ site_id: string }>();
			return [first?.brief, results?.length];
		});
		expect(rows).toEqual(['Ton sobre.', 1]);
		expect(timing.queries).toBe(3);
		expect(timing.dbMs).toBeGreaterThanOrEqual(0);
	});

	it('ne compte rien hors d’une requête mesurée, ni sur une autre requête', async () => {
		const db = withTiming(memoryD1(MIGRATIONS));
		const timing = startTiming();
		await db.prepare('SELECT 1 AS n').first();
		const other = startTiming();
		await timed(other, () => db.prepare('SELECT 1 AS n').first());
		expect([timing.queries, other.queries]).toEqual([0, 1]);
	});

	it('passe à un lot les requêtes préparées d’origine, et les compte une par une', async () => {
		const raw = memoryD1(MIGRATIONS);
		const db = withTiming(raw);
		const timing = startTiming();
		await timed(timing, () =>
			db.batch([
				db.prepare('INSERT INTO assistant_briefs (site_id, brief, updated_at) VALUES (?, ?, ?)').bind('site-1', 'a', 'now'),
				db.prepare('INSERT INTO assistant_briefs (site_id, brief, updated_at) VALUES (?, ?, ?)').bind('site-2', 'b', 'now')
			])
		);
		expect(timing.queries).toBe(2);
		expect((await raw.prepare('SELECT COUNT(*) AS n FROM assistant_briefs').first<{ n: number }>())?.n).toBe(2);
	});

	it('appelle la base et ses requêtes avec leur propre objet, comme l’exige une classe native', async () => {
		// Comme les objets de D1 : une méthode appelée sur autre chose que l'objet d'origine lève une erreur.
		class NativeStatement {
			#values: unknown[] = [];
			bind(...values: unknown[]) {
				const next = new NativeStatement();
				next.#values = values;
				return next;
			}
			async first<T = Record<string, unknown>>(): Promise<T | null> {
				return { n: this.#values.length } as T;
			}
			async all<T = Record<string, unknown>>(): Promise<{ results?: T[] }> {
				return { results: [{ n: this.#values.length } as T] };
			}
			async run(): Promise<unknown> {
				return { changes: this.#values.length };
			}
		}
		class NativeDatabase {
			#open = true;
			prepare(_query: string) {
				if (!this.#open) throw new Error('closed');
				return new NativeStatement();
			}
			async batch(statements: NativeStatement[]) {
				return Promise.all(statements.map((statement) => statement.run()));
			}
		}
		const db = withTiming(new NativeDatabase());
		const timing = startTiming();
		const outcome = await timed(timing, async () => [
			await db.prepare('q').bind(1, 2).first(),
			await db.batch([db.prepare('q').bind(1), db.prepare('q')])
		]);
		expect(outcome).toEqual([{ n: 2 }, [{ changes: 1 }, { changes: 0 }]]);
		expect(timing.queries).toBe(3);
	});

	it('compte une requête qui échoue, et laisse passer son erreur', async () => {
		const db = withTiming(memoryD1(MIGRATIONS));
		const timing = startTiming();
		await expect(timed(timing, () => db.prepare('SELECT * FROM table_absente').all())).rejects.toThrow();
		expect(timing.queries).toBe(1);
	});
});

describe('en-tête Server-Timing', () => {
	it('donne la base, le total et le démarrage à froid', () => {
		expect(serverTimingHeader({ startedAt: 100, dbMs: 12.34, queries: 9, cold: false }, 250.06)).toBe(
			'db;dur=12.3;desc="9 queries", total;dur=150.1'
		);
		expect(serverTimingHeader({ startedAt: 0, dbMs: 0, queries: 0, cold: true }, 5)).toBe(
			'db;dur=0;desc="0 queries", total;dur=5, cold;desc="first request of this server instance"'
		);
	});
});
