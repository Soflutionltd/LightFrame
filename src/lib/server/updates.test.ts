import { env } from 'cloudflare:workers';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const settingsStore = new Map<string, string>();
let dbEnabled = true;

function mockD1() {
	return {
		prepare(sql: string) {
			return {
				bind(...params: unknown[]) {
					return {
						async first<T>() {
							if (sql.startsWith('SELECT value FROM instance_settings')) {
								const value = settingsStore.get(String(params[0]));
								return (value !== undefined ? { value } : null) as T | null;
							}
							return null;
						},
						async run() {
							if (sql.startsWith('INSERT INTO instance_settings')) {
								settingsStore.set(String(params[0]), String(params[1]));
							} else if (sql.startsWith('DELETE FROM instance_settings')) {
								settingsStore.delete(String(params[0]));
							}
							return { success: true };
						}
					};
				}
			};
		}
	};
}

vi.mock('#lib/db/server.js', () => ({ getServerD1: () => (dbEnabled ? mockD1() : null) }));

const {
	clearSelfUpdateCredentials,
	getAutoUpdate,
	getSelfUpdateConfigStatus,
	installedAt,
	installedVersion,
	ManualUpdateValidationError,
	resolveInstalledAt,
	resolveUpdateMode,
	saveSelfUpdateCredentials,
	setAutoUpdate,
	updateMode,
	verifySelfUpdateCredentials
} = await import('./updates.js');

const KEYS = ['INSTANCE_SLUG', 'CF_UPDATE_TOKEN', 'CF_ACCOUNT_ID', 'WORKER_NAME', 'BETTER_AUTH_SECRET'] as const;
const VALID_SECRET = '0123456789abcdef0123456789abcdef';
const VALID_ACCOUNT = '4fbe21cb1985930fcedf8382b4f73b54';

beforeEach(() => {
	settingsStore.clear();
	dbEnabled = true;
});

afterEach(() => {
	for (const key of KEYS) delete env[key];
});

describe('mode de mise à jour', () => {
	it('reste « fleet » pour une instance de la flotte, même si un jeton est présent', () => {
		Object.assign(env, { INSTANCE_SLUG: 'mon-site', CF_UPDATE_TOKEN: 't', CF_ACCOUNT_ID: 'a', WORKER_NAME: 'w' });
		expect(updateMode()).toBe('fleet');
	});

	it('est « self » hors flotte avec jeton, compte et nom du Worker', () => {
		Object.assign(env, { CF_UPDATE_TOKEN: 't', CF_ACCOUNT_ID: 'a', WORKER_NAME: 'w' });
		expect(updateMode()).toBe('self');
	});

	it('est « manual » hors flotte sans jeton', () => {
		Object.assign(env, { CF_ACCOUNT_ID: 'a', WORKER_NAME: 'w' });
		expect(updateMode()).toBe('manual');
	});
});

describe('jeton Cloudflare chiffré en base D1', () => {
	const okFetcher: typeof fetch = async () =>
		new Response(JSON.stringify({ success: true, result: { bindings: [{ name: 'AUTH_DB', type: 'd1', id: 'db-1' }] } }), {
			status: 200,
			headers: { 'content-type': 'application/json' }
		});

	const koFetcher: typeof fetch = async () =>
		new Response(JSON.stringify({ success: false, errors: [{ code: 10000, message: 'Authentication error' }] }), {
			status: 403,
			headers: { 'content-type': 'application/json' }
		});

	it('vérifie le jeton, le chiffre en base et passe resolveUpdateMode() en « self »', async () => {
		Object.assign(env, {
			BETTER_AUTH_SECRET: VALID_SECRET,
			CF_ACCOUNT_ID: VALID_ACCOUNT,
			WORKER_NAME: 'mon-site'
		});

		expect(await resolveUpdateMode()).toBe('manual');
		await saveSelfUpdateCredentials({ token: 'cf-secret-token-123' }, okFetcher);

		const rawStored = settingsStore.get('cf_update_credentials');
		expect(rawStored).toBeDefined();
		expect(rawStored).not.toContain('cf-secret-token-123');
		expect(await resolveUpdateMode()).toBe('self');

		const status = await getSelfUpdateConfigStatus();
		expect(status).toEqual({
			source: 'stored',
			hasEnvAccountId: true,
			hasEnvWorkerName: true,
			accountId: VALID_ACCOUNT,
			workerName: 'mon-site'
		});
	});

	it('accepte accountId et workerName saisis si absents des variables d’environnement', async () => {
		Object.assign(env, { BETTER_AUTH_SECRET: VALID_SECRET });
		await saveSelfUpdateCredentials(
			{ token: 'cf-secret-token-456', accountId: VALID_ACCOUNT, workerName: 'mon-worker' },
			okFetcher
		);

		expect(await resolveUpdateMode()).toBe('self');
		expect(await getSelfUpdateConfigStatus()).toEqual({
			source: 'stored',
			hasEnvAccountId: false,
			hasEnvWorkerName: false,
			accountId: VALID_ACCOUNT,
			workerName: 'mon-worker'
		});
	});

	it('refuse d’enregistrer si Cloudflare rejette le jeton', async () => {
		Object.assign(env, {
			BETTER_AUTH_SECRET: VALID_SECRET,
			CF_ACCOUNT_ID: VALID_ACCOUNT,
			WORKER_NAME: 'mon-site'
		});

		await expect(saveSelfUpdateCredentials({ token: 'bad-token' }, koFetcher)).rejects.toThrow(/Authentication error/);
		expect(settingsStore.has('cf_update_credentials')).toBe(false);
		expect(await resolveUpdateMode()).toBe('manual');
	});

	it('valide les champs avant tout appel réseau', async () => {
		Object.assign(env, { BETTER_AUTH_SECRET: VALID_SECRET });
		const spy = vi.fn(okFetcher);

		await expect(saveSelfUpdateCredentials({ token: '   ', accountId: VALID_ACCOUNT, workerName: 'w' }, spy)).rejects.toThrow();
		await expect(saveSelfUpdateCredentials({ token: 'tok', accountId: 'invalid', workerName: 'w' }, spy)).rejects.toThrow();
		await expect(saveSelfUpdateCredentials({ token: 'tok', accountId: VALID_ACCOUNT, workerName: 'Bad Name!' }, spy)).rejects.toThrow();
		expect(spy).not.toHaveBeenCalled();
	});

	it('donne toujours la priorité au secret CF_UPDATE_TOKEN d’environnement', async () => {
		Object.assign(env, {
			BETTER_AUTH_SECRET: VALID_SECRET,
			CF_UPDATE_TOKEN: 'env-token',
			CF_ACCOUNT_ID: VALID_ACCOUNT,
			WORKER_NAME: 'mon-site'
		});

		expect((await getSelfUpdateConfigStatus()).source).toBe('env');
	});

	it('retire le jeton stocké et désactive auto_update si aucun secret env n’est présent', async () => {
		Object.assign(env, {
			BETTER_AUTH_SECRET: VALID_SECRET,
			CF_ACCOUNT_ID: VALID_ACCOUNT,
			WORKER_NAME: 'mon-site'
		});

		await saveSelfUpdateCredentials({ token: 'cf-secret-token-789' }, okFetcher);
		await setAutoUpdate(true);
		expect(await getAutoUpdate()).toBe(true);

		await clearSelfUpdateCredentials();
		expect(settingsStore.has('cf_update_credentials')).toBe(false);
		expect(await resolveUpdateMode()).toBe('manual');
		expect(await getAutoUpdate()).toBe(false);
	});
});

describe('date d’installation de la version active', () => {
	it('retourne la date de compilation quand aucune mise à jour auto-hébergée n’est plus récente', () => {
		const buildTime = '2026-12-08T19:45:00.000Z';
		expect(resolveInstalledAt(buildTime, [], '1.9.0')).toBe(buildTime);
		expect(
			resolveInstalledAt(
				buildTime,
				[
					{ version: '1.8.1', status: 'completed', conclusion: 'success', createdAt: '2026-12-09T10:00:00.000Z' },
					{ version: '1.9.0', status: 'completed', conclusion: 'failure', createdAt: '2026-12-09T11:00:00.000Z' }
				],
				'1.9.0'
			)
		).toBe(buildTime);
	});

	it('préfère la date d’une installation auto-hébergée réussie plus récente que le build', () => {
		const buildTime = '2026-12-08T19:45:00.000Z';
		const runTime = '2026-12-11T08:15:00.000Z';
		expect(
			resolveInstalledAt(
				buildTime,
				[{ version: '1.9.0', status: 'completed', conclusion: 'success', createdAt: runTime }],
				'1.9.0'
			)
		).toBe(runTime);
	});

	it('lit la date depuis instance_settings si une installation réussie y est enregistrée', async () => {
		const futureInstall = '2099-01-01T12:00:00.000Z';
		settingsStore.set(
			'self_update_runs',
			JSON.stringify([{ id: 1, version: installedVersion(), status: 'completed', conclusion: 'success', createdAt: futureInstall, url: 'https://example.test' }])
		);
		expect(await installedAt()).toBe(futureInstall);
	});
});

describe('vérification d’un jeton ponctuel (usage unique)', () => {
	const okFetcher: typeof fetch = async () =>
		new Response(JSON.stringify({ success: true, result: { bindings: [{ name: 'AUTH_DB', type: 'd1', id: 'db-1' }] } }), {
			status: 200,
			headers: { 'content-type': 'application/json' }
		});

	const koFetcher: typeof fetch = async () =>
		new Response(JSON.stringify({ success: false, errors: [{ code: 10000, message: 'Authentication error' }] }), {
			status: 403,
			headers: { 'content-type': 'application/json' }
		});

	it('valide le jeton auprès de Cloudflare sans rien stocker en base ni activer auto_update', async () => {
		Object.assign(env, { CF_ACCOUNT_ID: VALID_ACCOUNT, WORKER_NAME: 'mon-site' });

		const verified = await verifySelfUpdateCredentials({ token: 'cf-oneshot-token' }, okFetcher);
		expect(verified.target).toEqual({
			token: 'cf-oneshot-token',
			accountId: VALID_ACCOUNT,
			workerName: 'mon-site'
		});
		expect(settingsStore.has('cf_update_credentials')).toBe(false);
		expect(await resolveUpdateMode()).toBe('manual');
		expect(await getAutoUpdate()).toBe(false);
	});

	it('lève ManualUpdateValidationError si le jeton est vide ou refusé par Cloudflare', async () => {
		Object.assign(env, { CF_ACCOUNT_ID: VALID_ACCOUNT, WORKER_NAME: 'mon-site' });

		await expect(verifySelfUpdateCredentials({ token: '   ' }, okFetcher)).rejects.toBeInstanceOf(
			ManualUpdateValidationError
		);
		await expect(verifySelfUpdateCredentials({ token: 'bad-token' }, koFetcher)).rejects.toBeInstanceOf(
			ManualUpdateValidationError
		);
		expect(settingsStore.has('cf_update_credentials')).toBe(false);
	});
});
