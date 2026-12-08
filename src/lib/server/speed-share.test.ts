import { readFileSync } from 'node:fs';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import { describe, expect, it, vi } from 'vitest';
import type { D1Like } from '#lib/db/d1-adapter.js';
import type { SpeedAudit } from '#lib/types/speed.js';
import { latestSpeedAudits, saveSpeedAudit, type ParsedSpeed, type SpeedReportStore } from './pagespeed';
import { MAX_ACTIVE_SHARES, SHARE_DAYS, createSpeedShare, listSpeedShares, readSpeedShare, revokeSpeedShare } from './speed-share';

vi.mock('#lib/db/server.js', () => ({ getServerD1: vi.fn(), getServerDb: vi.fn() }));
vi.mock('#lib/server/site-loader.js', () => ({ isSiteInstance: vi.fn() }));

const SITE = 'site-1';
const NOW = new Date('2026-12-01T10:00:00Z');
const FRAME = 'data:image/jpeg;base64,AAAA';

function memoryD1(): { db: D1Like; raw: DatabaseSync } {
	const raw = new DatabaseSync(':memory:');
	for (const migration of ['0014_speed_audits', '0040_speed_passes', '0055_speed_shares']) raw.exec(readFileSync(`migrations/${migration}.sql`, 'utf8'));
	const db: D1Like = {
		prepare(query: string) {
			const statement = (values: unknown[]) => ({
				bind: (...next: unknown[]) => statement(next),
				first: async <T>() => (raw.prepare(query).get(...(values as SQLInputValue[])) as T | undefined) ?? null,
				all: async <T>() => ({ results: raw.prepare(query).all(...(values as SQLInputValue[])) as T[] }),
				run: async () => raw.prepare(query).run(...(values as SQLInputValue[]))
			});
			return statement([]);
		}
	};
	return { db, raw };
}

function memoryStore(): SpeedReportStore & { files: Map<string, string> } {
	const files = new Map<string, string>();
	return {
		files,
		get: async (key) => {
			const value = files.get(key);
			return value === undefined ? null : { text: async () => value };
		},
		put: async (key, value) => void files.set(key, value),
		delete: async (keys) => void keys.forEach((key) => files.delete(key))
	};
}

function parsed(performance: number): ParsedSpeed {
	return { scores: { performance, accessibility: 90, 'best-practices': 100, seo: 80 }, metrics: { lcp: { value: 2000, display: '2,0 s', score: 0.9 } }, advice: [], lighthouseVersion: '13.6.0' };
}

const REPORT = JSON.stringify({ lighthouseResult: { audits: { 'screenshot-thumbnails': { details: { items: [{ timing: 300, data: FRAME }] } }, 'final-screenshot': { details: { data: FRAME } } } } });

async function setup() {
	const { db, raw } = memoryD1();
	const store = memoryStore();
	const save = (path: string, strategy: 'mobile' | 'desktop', performance: number, report?: string) =>
		saveSpeedAudit(db, { siteId: SITE, path, strategy, parsed: parsed(performance), report, reports: store, now: NOW });
	await save('/', 'mobile', 95, REPORT);
	await save('/', 'desktop', 99);
	await save('https://ancien.example.com/', 'mobile', 40, REPORT);
	const sides = {
		a: { label: 'https://ancien.example.com/', audits: await latestSpeedAudits(db, SITE, 'https://ancien.example.com/') },
		b: { label: 'https://www.example.com/', audits: await latestSpeedAudits(db, SITE, '/') }
	};
	return { db, raw, store, sides };
}

describe('liens partagés', () => {
	it('crée un lien : jeton long, seule son empreinte en base, copie figée lisible par le jeton', async () => {
		const { db, raw, store, sides } = await setup();
		const outcome = await createSpeedShare(db, store, { siteId: SITE, userId: 'u1', ...sides, now: NOW });
		if (outcome.status !== 'created') throw new Error('lien attendu');
		expect(outcome.token).toMatch(/^[A-Za-z0-9_-]{43}$/);
		expect(outcome.expiresAt).toBe(new Date(NOW.getTime() + SHARE_DAYS * 86_400_000).toISOString());

		const row = raw.prepare('SELECT * FROM speed_shares').get() as Record<string, string>;
		expect(row.token_hash).toMatch(/^[0-9a-f]{64}$/);
		expect(JSON.stringify(row)).not.toContain(outcome.token);
		expect(row.payload_key).toBe(`speed-shares/${SITE}/${outcome.id}.json`);

		const payload = await readSpeedShare(db, store, outcome.token, NOW);
		// Seul le mobile est mesuré des deux côtés : l'ordinateur n'est pas partagé.
		expect(Object.keys(payload?.devices ?? {})).toEqual(['mobile']);
		const mobile = payload?.devices.mobile;
		expect(mobile?.a).toEqual({ label: 'https://ancien.example.com/', measuredAt: NOW.toISOString(), lighthouseVersion: '13.6.0', runs: 1, scores: { performance: 40, accessibility: 90, 'best-practices': 100, seo: 80 } });
		expect(mobile?.comparison.scores.performance).toMatchObject({ a: 40, b: 95, verdict: 'better' });
		expect(mobile?.films).toEqual({
			a: [{ ms: 300, data: FRAME, final: false }, { ms: 300, data: FRAME, final: true }],
			b: [{ ms: 300, data: FRAME, final: false }, { ms: 300, data: FRAME, final: true }]
		});
	});

	it('ne partage ni le détail des requêtes ni les identifiants internes', async () => {
		const { db, store, sides } = await setup();
		const outcome = await createSpeedShare(db, store, { siteId: SITE, userId: 'u1', ...sides, now: NOW });
		if (outcome.status !== 'created') throw new Error('lien attendu');
		const copy = [...store.files.entries()].find(([key]) => key.startsWith('speed-shares/'))?.[1] ?? '';
		const audit = sides.b.audits.mobile as SpeedAudit;
		expect(copy).not.toContain(audit.id);
		// Le nombre de requêtes est comparé, mais ni le détail par ressource ni les passages ne sortent.
		expect(copy).not.toContain('"detail"');
		expect(copy).not.toContain('"passes"');
		expect(copy).not.toContain('"hasReport"');
		expect(copy).not.toContain('u1');
	});

	it('un jeton faux, mal formé, expiré ou révoqué ne rend rien', async () => {
		const { db, store, sides } = await setup();
		const outcome = await createSpeedShare(db, store, { siteId: SITE, userId: null, ...sides, now: NOW });
		if (outcome.status !== 'created') throw new Error('lien attendu');
		const other = outcome.token.slice(0, -1) + (outcome.token.endsWith('A') ? 'B' : 'A');
		expect(await readSpeedShare(db, store, other, NOW)).toBeNull();
		expect(await readSpeedShare(db, store, 'court', NOW)).toBeNull();
		expect(await readSpeedShare(db, store, `${outcome.token}'`, NOW)).toBeNull();

		const dayBefore = new Date(NOW.getTime() + (SHARE_DAYS - 1) * 86_400_000);
		const dayAfter = new Date(NOW.getTime() + (SHARE_DAYS + 1) * 86_400_000);
		expect(await readSpeedShare(db, store, outcome.token, dayBefore)).not.toBeNull();
		expect(await readSpeedShare(db, store, outcome.token, dayAfter)).toBeNull();
		expect(await listSpeedShares(db, SITE, dayAfter)).toEqual([]);

		// Un autre site ne peut pas couper ce lien.
		expect(await revokeSpeedShare(db, store, 'autre-site', outcome.id, NOW)).toBe(false);
		expect(await readSpeedShare(db, store, outcome.token, NOW)).not.toBeNull();
		expect(await revokeSpeedShare(db, store, SITE, outcome.id, NOW)).toBe(true);
		expect(await readSpeedShare(db, store, outcome.token, NOW)).toBeNull();
		expect([...store.files.keys()].some((key) => key.startsWith('speed-shares/'))).toBe(false);
		expect(await revokeSpeedShare(db, store, SITE, outcome.id, NOW)).toBe(false);
	});

	it('liste les liens valables du site, sans jamais leur jeton', async () => {
		const { db, store, sides } = await setup();
		const first = await createSpeedShare(db, store, { siteId: SITE, userId: null, ...sides, now: NOW });
		const second = await createSpeedShare(db, store, { siteId: SITE, userId: null, ...sides, now: new Date(NOW.getTime() + 60_000) });
		if (first.status !== 'created' || second.status !== 'created') throw new Error('liens attendus');
		const list = await listSpeedShares(db, SITE, new Date(NOW.getTime() + 120_000));
		expect(list.map((share) => share.id)).toEqual([second.id, first.id]);
		expect(list[0]).toMatchObject({ aLabel: 'https://ancien.example.com/', bLabel: 'https://www.example.com/' });
		expect(JSON.stringify(list)).not.toContain(first.token);
		expect(await listSpeedShares(db, 'autre-site', NOW)).toEqual([]);
	});

	it('refuse un partage sans appareil commun, et au-delà du plafond de liens', async () => {
		const { db, store, sides } = await setup();
		const empty = await createSpeedShare(db, store, { siteId: SITE, userId: null, a: { label: 'A', audits: { desktop: sides.b.audits.desktop } }, b: { label: 'B', audits: { mobile: sides.b.audits.mobile } }, now: NOW });
		expect(empty).toEqual({ status: 'empty' });
		for (let index = 0; index < MAX_ACTIVE_SHARES; index += 1) {
			expect((await createSpeedShare(db, store, { siteId: SITE, userId: null, ...sides, now: NOW })).status).toBe('created');
		}
		expect(await createSpeedShare(db, store, { siteId: SITE, userId: null, ...sides, now: NOW })).toEqual({ status: 'limit' });
		// Le plafond est par site, et un lien expiré ne compte plus.
		const later = new Date(NOW.getTime() + (SHARE_DAYS + 1) * 86_400_000);
		expect((await createSpeedShare(db, store, { siteId: SITE, userId: null, ...sides, now: later })).status).toBe('created');
	});

	it('efface les liens morts et leur copie à la création suivante, sans toucher aux autres sites', async () => {
		const { db, raw, store, sides } = await setup();
		const old = await createSpeedShare(db, store, { siteId: SITE, userId: null, ...sides, now: NOW });
		const cut = await createSpeedShare(db, store, { siteId: SITE, userId: null, ...sides, now: NOW });
		const foreign = await createSpeedShare(db, store, { siteId: 'autre-site', userId: null, ...sides, now: NOW });
		if (old.status !== 'created' || cut.status !== 'created' || foreign.status !== 'created') throw new Error('liens attendus');
		await revokeSpeedShare(db, store, SITE, cut.id, NOW);
		const later = new Date(NOW.getTime() + (SHARE_DAYS + 1) * 86_400_000);
		const fresh = await createSpeedShare(db, store, { siteId: SITE, userId: null, ...sides, now: later });
		if (fresh.status !== 'created') throw new Error('lien attendu');
		const rows = raw.prepare('SELECT id FROM speed_shares ORDER BY id').all() as Array<{ id: string }>;
		expect(rows.map((row) => row.id).sort()).toEqual([foreign.id, fresh.id].sort());
		expect([...store.files.keys()].filter((key) => key.startsWith('speed-shares/')).sort()).toEqual(
			[`speed-shares/autre-site/${foreign.id}.json`, `speed-shares/${SITE}/${fresh.id}.json`].sort()
		);
	});

	it('ne laisse pas de copie orpheline si l’écriture en base échoue', async () => {
		const { db, store, sides } = await setup();
		const failing: D1Like = {
			prepare(query: string) {
				if (query.includes('INSERT INTO speed_shares')) throw new Error('base indisponible');
				return db.prepare(query);
			}
		};
		await expect(createSpeedShare(failing, store, { siteId: SITE, userId: null, ...sides, now: NOW })).rejects.toThrow('base indisponible');
		expect([...store.files.keys()].some((key) => key.startsWith('speed-shares/'))).toBe(false);
	});
});
