/**
 * LIGHTFRAME — Portable runtime bridge (Cloudflare Workers and Node / VPS).
 *
 * Isolates `cloudflare:workers` (`env`, `waitUntil`) and the Workers `caches.default` API
 * behind a small platform contract so business modules (HTML cache, storage, background jobs)
 * do not crash or lock in to Cloudflare when hosted on a VPS or Docker container.
 */
import { env as workerEnv, waitUntil as workerWaitUntil } from 'cloudflare:workers';

export type EnvBindings = Record<string, unknown>;

export interface EdgeCacheLike {
	match(key: Request): Promise<Response | undefined>;
	put(key: Request, response: Response): Promise<void>;
	delete?(key: Request): Promise<boolean>;
}

/**
 * Reads an environment variable from explicit bindings, Cloudflare Workers `env`,
 * or `process.env` (Node / VPS), returning a trimmed string or `''`.
 */
export function getEnvString(key: string, bindings?: EnvBindings): string {
	if (bindings !== undefined) {
		const fromBindings = bindings[key];
		return typeof fromBindings === 'string' ? fromBindings.trim() : '';
	}

	const fromWorker = (workerEnv as unknown as EnvBindings | undefined)?.[key];
	if (typeof fromWorker === 'string') return fromWorker.trim();

	const proc = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process;
	const fromNode = proc?.env?.[key];
	return typeof fromNode === 'string' ? fromNode.trim() : '';
}

/** Reads a runtime binding (such as a D1 database or R2 bucket) from bindings or Workers `env`. */
export function getEnvBinding<T>(key: string, bindings?: EnvBindings): T | undefined {
	const source = bindings ?? (workerEnv as unknown as EnvBindings | undefined);
	return source?.[key] as T | undefined;
}

/** Returns Cloudflare Workers `caches.default` when available, or `null` on Node / VPS. */
export function getEdgeCache(): EdgeCacheLike | null {
	const globalCaches = (globalThis as { caches?: { default?: EdgeCacheLike } }).caches;
	const edge = globalCaches?.default;
	return edge && typeof edge.match === 'function' && typeof edge.put === 'function' ? edge : null;
}

/** Returns the Cloudflare Workers AI binding (`env.AI`) when available, or `undefined` on Node / VPS. */
export function getWorkersAiBinding(
	bindings?: EnvBindings
): { run: (model: string, input: Record<string, unknown>) => Promise<unknown> } | undefined {
	const source = bindings ?? (workerEnv as unknown as EnvBindings | undefined);
	const candidate = source?.AI;
	if (candidate && typeof (candidate as { run?: unknown }).run === 'function') {
		return candidate as { run: (model: string, input: Record<string, unknown>) => Promise<unknown> };
	}
	return undefined;
}

/** True when running in a Workers-like runtime providing `caches.default`. */
export function hasEdgeCache(): boolean {
	return getEdgeCache() !== null;
}

/**
 * Schedules a non-blocking background task. Uses `waitUntil` on Cloudflare Workers
 * and safely detaches the promise on Node / VPS without unhandled rejections.
 */
export function runInBackground(task: Promise<unknown>): void {
	const safe = task.catch((error: unknown) => {
		console.error('[platform] background task failed', error);
	});
	try {
		if (typeof workerWaitUntil === 'function') {
			workerWaitUntil(safe);
			return;
		}
	} catch {
		// Outside a Workers request context (Node / VPS / tests): promise is already handled above.
	}
	void safe;
}
