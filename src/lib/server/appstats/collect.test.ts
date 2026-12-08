import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { env } from 'cloudflare:workers';
import type { ExtensionId } from '#lib/extensions/index.js';
import { memoryD1 } from '../../../test/memory-d1';
import { createApiKey, revokeApiKey } from '../api-keys';
import { compactAnalytics, DAILY_RETENTION_DAYS } from '../analytics/store';
import { shiftDay } from '../analytics/classify';
import { APP_RATE_LIMIT, recordAppEvent, type AppEvent } from './store';

type Db = ReturnType<typeof memoryD1>;

const state: { db: Db | null; sites: Map<string, { id: string; extensions: ExtensionId[] }> } = { db: null, sites: new Map() };

vi.mock('#lib/db/server.js', () => ({
	getServerD1: () => state.db,
	getServerDb: () => ({ getSite: async (id: string) => state.sites.get(id) ?? null })
}));

const { collectAppEvent } = await import('./collect');

const IP = '203.0.113.7';
const AGENT = 'MonApp/2.4.1 CFNetwork/1568.200.51 Darwin/24.1.0';
const SCREEN = { type: 'screen', name: 'accueil', platform: 'ios', app_version: '2.4.1', os_version: '18.1', language: 'fr-FR' };

let db: Db;
let appKey: string;

async function key(scopes: string[], siteId: string | null = 'site-a'): Promise<string> {
	const { plain } = await createApiKey(db, { userId: 'alice', name: 'MonApp', siteId, scopes });
	return plain;
}

function send(body: unknown, options: { key?: string | null; ip?: string; agent?: string; raw?: string; country?: string } = {}): Promise<Response> {
	const headers = new Headers({ 'content-type': 'application/json', 'user-agent': options.agent ?? AGENT });
	const bearer = options.key === undefined ? appKey : options.key;
	if (bearer !== null) headers.set('authorization', `Bearer ${bearer}`);
	const request = new Request('https://site.example/api/collect/app', {
		method: 'POST',
		headers,
		body: options.raw ?? JSON.stringify(body)
	});
	Object.defineProperty(request, 'cf', { value: { country: options.country ?? 'FR', city: 'Calvi', timezone: 'Europe/Paris' } });
	return collectAppEvent({ request, clientAddress: options.ip ?? IP });
}

type Row = Record<string, string | number | null>;
const rows = () => db.raw.prepare('SELECT * FROM app_events ORDER BY id').all() as Row[];
const count = (table: string) => (db.raw.prepare(`SELECT COUNT(*) AS total FROM ${table}`).get() as { total: number }).total;

beforeEach(async () => {
	vi.useFakeTimers({ toFake: ['Date'] });
	vi.setSystemTime(new Date('2026-11-30T10:00:00Z'));
	db = memoryD1(['0004_api_keys.sql', '0011_analytics.sql', '0046_app_events.sql']);
	state.db = db;
	state.sites = new Map([
		['site-a', { id: 'site-a', extensions: ['appstats'] }],
		['site-b', { id: 'site-b', extensions: ['gallery', 'shop'] }]
	]);
	env.CONTENT_DB = db as unknown as typeof env.CONTENT_DB;
	appKey = await key(['appstats:write']);
});

afterEach(() => {
	vi.useRealTimers();
});

describe('POST /api/collect/app, événement accepté', () => {
	it('répond 204 sans cache et enregistre l’événement pour le site de la clé', async () => {
		const response = await send({ ...SCREEN, label: 'Page d’accueil' });
		expect(response.status).toBe(204);
		expect(response.headers.get('cache-control')).toBe('no-store');
		expect(response.headers.get('access-control-allow-origin')).toBeNull();
		expect(rows()).toEqual([
			{
				id: 1,
				site_id: 'site-a',
				day: '2026-11-30',
				created_at: Date.parse('2026-11-30T10:00:00Z'),
				visitor: expect.stringMatching(/^[0-9a-f]{32}$/),
				type: 'screen',
				name: 'accueil',
				label: 'Page d’accueil',
				platform: 'ios',
				app_version: '2.4.1',
				os_version: '18.1',
				language: 'fr-FR',
				country: 'FR'
			}
		]);
	});

	it('enregistre une ouverture sans nom, et un événement nommé', async () => {
		expect((await send({ type: 'open', platform: 'android' })).status).toBe(204);
		expect((await send({ type: 'event', name: 'inscription_terminee', platform: 'android' })).status).toBe(204);
		expect(rows().map((row) => [row.type, row.name, row.platform, row.app_version, row.language])).toEqual([
			['open', null, 'android', null, null],
			['event', 'inscription_terminee', 'android', null, null]
		]);
	});

	it('masque les coordonnées dans le libellé et ignore une langue invalide', async () => {
		await send({ type: 'event', name: 'contact', label: '  Écrire à   jean@exemple.fr ', platform: 'ios', language: 'français' });
		expect(rows()[0]).toMatchObject({ label: 'Écrire à [e-mail]', language: null });
	});
});

describe('POST /api/collect/app, vie privée', () => {
	it('n’enregistre ni l’adresse IP ni le client HTTP, seulement l’empreinte du jour', async () => {
		await send(SCREEN);
		const columns = (db.raw.prepare('PRAGMA table_info(app_events)').all() as Array<{ name: string }>).map((column) => column.name);
		expect(columns).toEqual(['id', 'site_id', 'day', 'created_at', 'visitor', 'type', 'name', 'label', 'platform', 'app_version', 'os_version', 'language', 'country']);
		const stored = JSON.stringify([rows(), db.raw.prepare('SELECT * FROM analytics_salts').all()]);
		expect(stored).not.toContain(IP);
		expect(stored).not.toContain('CFNetwork');
		expect(stored).not.toContain('Calvi');
	});

	it('reconnaît la même personne dans la journée, pas le lendemain', async () => {
		await send(SCREEN);
		await send({ type: 'open', platform: 'ios' });
		await send(SCREEN, { ip: '198.51.100.20' });
		vi.setSystemTime(new Date('2026-12-01T10:00:00Z'));
		await send(SCREEN);
		const visitors = rows().map((row) => row.visitor);
		expect(visitors[1]).toBe(visitors[0]);
		expect(visitors[2]).not.toBe(visitors[0]);
		expect(visitors[3]).not.toBe(visitors[0]);
		expect(new Set(visitors).size).toBe(3);
	});

	it('refuse un identifiant d’appareil ou de personne, et un site nommé dans le corps', async () => {
		for (const extra of ['device_id', 'user_id', 'site_id']) {
			expect((await send({ ...SCREEN, [extra]: 'site-b' })).status, extra).toBe(400);
		}
		expect(rows()).toEqual([]);
	});
});

describe('POST /api/collect/app, clé d’envoi', () => {
	it('répond 401 sans clé, avec une clé inconnue ou révoquée', async () => {
		expect((await send(SCREEN, { key: null })).status).toBe(401);
		expect((await send(SCREEN, { key: 'lf_inconnue' })).status).toBe(401);
		expect((await send(SCREEN, { key: 'pas-une-cle' })).status).toBe(401);
		const { plain, record } = await createApiKey(db, { userId: 'alice', name: 'Ancienne', siteId: 'site-a', scopes: ['appstats:write'] });
		expect(await revokeApiKey(db, 'alice', record.id)).toBe(true);
		const revoked = await send(SCREEN, { key: plain });
		expect(revoked.status).toBe(401);
		expect(revoked.headers.get('cache-control')).toBe('no-store');
		expect(rows()).toEqual([]);
	});

	it('refuse toute autre portée : clé complète, droit de l’API v1, droit mêlé, clé sans site', async () => {
		const refused = [
			await key(['*']),
			await key(['pages:write']),
			await key(['sites:*']),
			await key(['appstats:write', 'pages:read']),
			await key(['appstats:write'], null)
		];
		for (const plain of refused) expect((await send(SCREEN, { key: plain })).status).toBe(403);
		expect(rows()).toEqual([]);
	});

	it('la clé désigne le site : deux clés, deux sites', async () => {
		state.sites.set('site-b', { id: 'site-b', extensions: ['appstats'] });
		await send(SCREEN);
		await send(SCREEN, { key: await key(['appstats:write'], 'site-b') });
		expect(rows().map((row) => row.site_id)).toEqual(['site-a', 'site-b']);
	});
});

describe('POST /api/collect/app, refus et limites', () => {
	it('répond 400 à un corps illisible ou invalide', async () => {
		expect((await send(null, { raw: '{"type":' })).status).toBe(400);
		expect((await send(null, { raw: '' })).status).toBe(400);
		expect((await send({ type: 'screen', platform: 'ios' })).status).toBe(400);
		expect((await send({ type: 'screen', name: 'Accueil', platform: 'ios' })).status).toBe(400);
		expect((await send([SCREEN])).status).toBe(400);
		expect(rows()).toEqual([]);
	});

	it('répond 413 à un corps trop gros', async () => {
		expect((await send(null, { raw: JSON.stringify({ ...SCREEN, label: 'x'.repeat(5000) }) })).status).toBe(413);
		expect(rows()).toEqual([]);
	});

	it('extension inactive ou site disparu : 204, rien d’enregistré', async () => {
		const other = await send(SCREEN, { key: await key(['appstats:write'], 'site-b') });
		expect(other.status).toBe(204);
		expect(other.headers.get('cache-control')).toBe('no-store');
		expect((await send(SCREEN, { key: await key(['appstats:write'], 'site-supprime') })).status).toBe(204);
		expect(count('app_events')).toBe(0);
		expect(count('analytics_salts')).toBe(0);
	});

	it(`répond 429 au-delà de ${APP_RATE_LIMIT.count} événements par minute pour une même empreinte`, async () => {
		for (let sent = 0; sent < APP_RATE_LIMIT.count; sent++) expect((await send({ type: 'open', platform: 'ios' })).status).toBe(204);
		const limited = await send({ type: 'open', platform: 'ios' });
		expect(limited.status).toBe(429);
		expect(limited.headers.get('cache-control')).toBe('no-store');
		expect(count('app_events')).toBe(APP_RATE_LIMIT.count);

		// Une autre adresse n'est pas touchée ; la minute passée, la première repart.
		expect((await send(SCREEN, { ip: '198.51.100.20' })).status).toBe(204);
		vi.setSystemTime(new Date(Date.now() + APP_RATE_LIMIT.windowMs + 1));
		expect((await send(SCREEN)).status).toBe(204);
	});
});

describe('conservation des événements d’application', () => {
	const TODAY = '2026-11-30';
	const event: AppEvent = {
		siteId: 'site-a',
		visitor: 'a'.repeat(32),
		type: 'open',
		name: null,
		label: null,
		platform: 'ios',
		appVersion: null,
		osVersion: null,
		language: null,
		country: null
	};
	const days = () => rows().map((row) => row.day);

	it('garde 25 mois, supprime au-delà', async () => {
		const limit = shiftDay(TODAY, -DAILY_RETENTION_DAYS);
		const tooOld = shiftDay(limit, -1);
		for (const day of [tooOld, limit, shiftDay(TODAY, -400), TODAY]) await recordAppEvent(db, event, new Date(`${day}T12:00:00Z`));
		expect(DAILY_RETENTION_DAYS).toBeLessThanOrEqual(25 * 31);
		await compactAnalytics(db, TODAY);
		expect(days()).toEqual([limit, shiftDay(TODAY, -400), TODAY]);
		await compactAnalytics(db, TODAY);
		expect(days()).toEqual([limit, shiftDay(TODAY, -400), TODAY]);
	});

	it('le premier événement d’une journée déclenche la purge', async () => {
		await recordAppEvent(db, event, new Date('2024-01-15T12:00:00Z'));
		expect((await send(SCREEN)).status).toBe(204);
		await vi.waitFor(() => expect(days()).toEqual([TODAY]));
	});
});
