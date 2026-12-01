import { env } from 'cloudflare:workers';
import { afterEach, describe, expect, it, vi } from 'vitest';

// La base n'entre pas dans le choix du mode ; son module tire des dépendances SvelteKit absentes sous Vitest.
vi.mock('#lib/db/server.js', () => ({ getServerD1: () => null }));

const { updateMode } = await import('./updates.js');

const KEYS = ['INSTANCE_SLUG', 'CF_UPDATE_TOKEN', 'CF_ACCOUNT_ID', 'WORKER_NAME'] as const;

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
