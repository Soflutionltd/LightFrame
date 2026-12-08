import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { env } from 'cloudflare:workers';
import { memoryD1 } from '../../test/memory-d1';
import { APP_EVENTS_SCOPE, authenticateBearer, createApiKey, hasScope, isAppEventsKey, isKnownScope } from './api-keys';
import { requireApiKey } from './v1/auth';

/** Droits demandés par les routes de l'API v1, lus dans leur code. */
function v1Scopes(): string[] {
	const scopes: string[] = [];
	const walk = (dir: string) => {
		for (const entry of readdirSync(dir, { withFileTypes: true })) {
			const path = join(dir, entry.name);
			if (entry.isDirectory()) walk(path);
			else if (entry.name === '+server.ts') {
				const source = readFileSync(path, 'utf8');
				const calls = source.match(/requireApiKey\(/g)?.length ?? 0;
				const withScope = [...source.matchAll(/requireApiKey\(\s*request\s*,\s*'([a-z]+:[a-z]+)'\s*\)/g)].map((match) => match[1]);
				expect(withScope.length, path).toBe(calls);
				scopes.push(...withScope);
			}
		}
	};
	walk('src/routes/api/v1');
	return scopes;
}

async function status(run: Promise<unknown>): Promise<number> {
	try {
		await run;
		return 200;
	} catch (error) {
		return (error as { status?: number }).status ?? 500;
	}
}

const bearer = (plain: string) => new Request('https://site.example/api/v1/sites', { headers: { authorization: `Bearer ${plain}` } });

describe('droits des clés d’API', () => {
	it('connaît le droit d’envoi, et lui seul dans son espace', () => {
		expect(APP_EVENTS_SCOPE).toBe('appstats:write');
		expect(isKnownScope(APP_EVENTS_SCOPE)).toBe(true);
		expect(isKnownScope('appstats:read')).toBe(false);
		expect(isKnownScope('appstats:*')).toBe(false);
		expect(isKnownScope('pages:write')).toBe(true);
		expect(isKnownScope('inconnu:read')).toBe(false);
	});

	it('une clé d’envoi porte ce droit et rien d’autre', () => {
		expect(isAppEventsKey([APP_EVENTS_SCOPE])).toBe(true);
		expect(isAppEventsKey(['*'])).toBe(false);
		expect(isAppEventsKey([APP_EVENTS_SCOPE, 'pages:read'])).toBe(false);
		expect(isAppEventsKey([])).toBe(false);
	});

	it('le droit d’envoi n’ouvre aucun droit de l’API v1', () => {
		const scopes = v1Scopes();
		expect(scopes.length).toBeGreaterThan(20);
		for (const scope of scopes) expect(hasScope([APP_EVENTS_SCOPE], scope), scope).toBe(false);
	});
});

describe('clé d’envoi face à l’API v1', () => {
	beforeEach(() => {
		env.CONTENT_DB = memoryD1(['0004_api_keys.sql']) as unknown as typeof env.CONTENT_DB;
	});

	it('est authentifiée, puis refusée sur chaque droit de l’API v1', async () => {
		const db = env.CONTENT_DB as unknown as ReturnType<typeof memoryD1>;
		const { plain } = await createApiKey(db, { userId: 'alice', name: 'MonApp', siteId: 'site-a', scopes: [APP_EVENTS_SCOPE] });
		const auth = await authenticateBearer(db, `Bearer ${plain}`);
		expect(auth?.scopes).toEqual([APP_EVENTS_SCOPE]);
		expect(auth?.siteId).toBe('site-a');
		for (const scope of new Set(v1Scopes())) expect(await status(requireApiKey(bearer(plain), scope)), scope).toBe(403);
	});

	it('une clé complète y reste acceptée, une clé inconnue refusée', async () => {
		const db = env.CONTENT_DB as unknown as ReturnType<typeof memoryD1>;
		const { plain } = await createApiKey(db, { userId: 'alice', name: 'Agent' });
		expect(await status(requireApiKey(bearer(plain), 'sites:read'))).toBe(200);
		expect(await status(requireApiKey(bearer('lf_inconnue'), 'sites:read'))).toBe(401);
	});
});
