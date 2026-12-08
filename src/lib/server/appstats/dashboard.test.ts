import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ExtensionId } from '#lib/extensions/index.js';
import { memoryD1 } from '../../../test/memory-d1';

const site = { id: 'site-a', user_id: 'alice', slug: 'a', extensions: ['appstats'] as ExtensionId[] };
/** Les événements d'application, plus la table des rôles (celle de la migration 0009, sans sa reprise des sites existants). */
function database() {
	const db = memoryD1(['0046_app_events.sql']);
	db.raw.exec('CREATE TABLE site_members (site_id TEXT NOT NULL, user_id TEXT NOT NULL, role TEXT NOT NULL, UNIQUE(site_id, user_id))');
	return db;
}

const state = { db: database() };

vi.mock('#lib/db/server.js', () => ({
	hasD1: () => true,
	getServerDb: () => ({ getSite: async (id: string) => (id === site.id ? site : null) }),
	getServerD1: () => state.db
}));

const { loadAppStatsDashboard } = await import('./dashboard');

function load(userId: string | null, siteId = 'site-a', query = '') {
	return loadAppStatsDashboard({
		params: { siteId },
		url: new URL(`https://site.example/admin/app-statistics${query}`),
		locals: { user: userId ? { id: userId } : undefined }
	});
}

async function status(run: Promise<unknown>): Promise<number> {
	try {
		await run;
		return 200;
	} catch (error) {
		return (error as { status?: number }).status ?? 500;
	}
}

function member(userId: string, role: string): void {
	state.db.raw.prepare("INSERT INTO site_members (site_id, user_id, role) VALUES ('site-a', ?, ?)").run(userId, role);
}

beforeEach(() => {
	state.db = database();
	site.extensions = ['appstats'];
});

describe('tableau de bord des statistiques d’application', () => {
	it('s’ouvre au propriétaire et à tout membre du site, dès le rôle auteur', async () => {
		expect(await status(load('alice'))).toBe(200);
		for (const role of ['admin', 'editor', 'author']) {
			member(`membre-${role}`, role);
			expect(await status(load(`membre-${role}`)), role).toBe(200);
		}
	});

	it('refuse l’appel sans session, un compte sans rôle et un autre site', async () => {
		expect(await status(load(null))).toBe(401);
		expect(await status(load('mallory'))).toBe(404);
		expect(await status(load('alice', 'site-b'))).toBe(404);
	});

	it('n’existe pas tant que l’extension n’est pas active', async () => {
		site.extensions = ['gallery', 'shop'];
		expect(await status(load('alice'))).toBe(404);
	});

	it('rend la période, le rapport et l’adresse d’envoi', async () => {
		const data = await load('alice', 'site-a', '?period=7d');
		expect(data.period).toBe('7d');
		expect(data.collectUrl).toBe('https://site.example/api/collect/app');
		expect(data.report?.connected).toBe(false);
		expect(data.report?.series).toHaveLength(7);
		expect((await load('alice')).period).toBe('30d');
	});
});
