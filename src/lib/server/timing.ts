/**
 * LIGHTFRAME — Mesure du temps passé côté serveur, par requête (en-tête `Server-Timing`).
 *
 * Dit où part le temps d'une réponse lente : dans la base (nombre de lectures, durée cumulée) ou
 * ailleurs, et si la requête est la première servie par cette instance du serveur (« cold »).
 * Coût : deux lectures d'horloge par requête à la base. L'en-tête n'est rendu que sur une adresse
 * provisoire ou à un membre connecté (voir hooks.server.ts) : un visiteur ne le reçoit pas.
 *
 * Sur Workers, l'horloge n'avance qu'aux entrées-sorties : le temps de calcul pur (rendu de la
 * page) n'est pas mesurable, seul le temps d'attente l'est.
 */
import { AsyncLocalStorage } from 'node:async_hooks';
import type { D1Like } from '#lib/db/d1-adapter.js';

export interface RequestTiming {
	startedAt: number;
	/** Durée cumulée des requêtes à la base, en millisecondes. Des requêtes parallèles s'additionnent. */
	dbMs: number;
	queries: number;
	/** Première requête servie par cette instance du serveur. */
	cold: boolean;
}

const current = new AsyncLocalStorage<RequestTiming>();
let servedByThisInstance = 0;

export function startTiming(now = performance.now()): RequestTiming {
	servedByThisInstance += 1;
	return { startedAt: now, dbMs: 0, queries: 0, cold: servedByThisInstance === 1 };
}

/** Exécute `run` en comptant sur `timing` les requêtes à la base faites pendant ce temps. */
export function timed<T>(timing: RequestTiming, run: () => Promise<T>): Promise<T> {
	return current.run(timing, run);
}

async function measured<T>(timing: RequestTiming, statements: number, run: () => Promise<T>): Promise<T> {
	const startedAt = performance.now();
	try {
		return await run();
	} finally {
		timing.dbMs += performance.now() - startedAt;
		timing.queries += statements;
	}
}

const EXECUTORS = new Set<PropertyKey>(['first', 'all', 'run', 'raw']);
/** Requête préparée d'origine de chaque requête mesurée : `batch` attend les vraies. */
const originals = new WeakMap<object, object>();

function timedStatement<T extends object>(statement: T): T {
	const proxy = new Proxy(statement, {
		get(target, property) {
			const value = Reflect.get(target, property, target) as unknown;
			if (typeof value !== 'function') return value;
			const method = value as (...args: unknown[]) => unknown;
			if (property === 'bind') return (...args: unknown[]) => timedStatement(method.apply(target, args) as object);
			if (!EXECUTORS.has(property)) return method.bind(target);
			return (...args: unknown[]) => {
				const timing = current.getStore();
				if (!timing) return method.apply(target, args);
				return measured(timing, 1, () => method.apply(target, args) as Promise<unknown>);
			};
		}
	});
	originals.set(proxy, statement);
	return proxy;
}

/** Base D1 dont les requêtes sont comptées sur la requête HTTP en cours ; sans effet hors d'une requête mesurée. */
export function withTiming<T extends D1Like>(db: T): T {
	return new Proxy(db, {
		get(target, property) {
			const value = Reflect.get(target, property, target) as unknown;
			if (typeof value !== 'function') return value;
			const method = value as (...args: unknown[]) => unknown;
			if (property === 'prepare') return (...args: unknown[]) => timedStatement(method.apply(target, args) as object);
			if (property === 'batch') {
				return (statements: object[], ...rest: unknown[]) => {
					const real = statements.map((statement) => originals.get(statement) ?? statement);
					const timing = current.getStore();
					if (!timing) return method.call(target, real, ...rest);
					return measured(timing, real.length, () => method.call(target, real, ...rest) as Promise<unknown>);
				};
			}
			return method.bind(target);
		}
	});
}

const round = (ms: number) => Math.round(ms * 10) / 10;

/** Valeur de l'en-tête `Server-Timing` pour une requête terminée à `now`. */
export function serverTimingHeader(timing: RequestTiming, now = performance.now()): string {
	const parts = [
		`db;dur=${round(timing.dbMs)};desc="${timing.queries} queries"`,
		`total;dur=${round(now - timing.startedAt)}`
	];
	if (timing.cold) parts.push('cold;desc="first request of this server instance"');
	return parts.join(', ');
}
