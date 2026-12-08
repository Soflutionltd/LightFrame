import { describe, expect, it } from 'vitest';
import { memoryD1 } from '../../../test/memory-d1';
import { grantSite, noteAssistantActivity } from '#lib/server/mcp/site-grants.js';
import { FALLBACK_SAY_LIMIT, MAX_TABS_PER_ACCOUNT, activeAssistants, messageRateLimited, recentMessages, saveMessage, signalPresence } from './store';

const content = () => memoryD1(['0001_init.sql', '0036_assistant_site_grants.sql', '0050_site_presence.sql']);
const NOW = new Date('2026-12-04T10:00:00.000Z');
const later = (ms: number) => new Date(NOW.getTime() + ms);

function auth() {
	const db = memoryD1([]);
	db.raw.exec(`CREATE TABLE user (id TEXT PRIMARY KEY, name TEXT, email TEXT NOT NULL);
		CREATE TABLE oauthClient (clientId TEXT PRIMARY KEY, name TEXT);
		INSERT INTO user VALUES ('ana', 'Ana', 'ana@example.com'), ('noah', NULL, 'noah@example.com');
		INSERT INTO oauthClient VALUES ('claude', 'Claude'), ('cursor', NULL);`);
	return db;
}

const message = (id: string, at: Date, body = id) => ({ id, userId: 'ana', name: 'Ana', body, mentions: ['noah'], at: at.toISOString() });

describe('messages du site', () => {
	it('rend les derniers messages dans l’ordre, avec leurs mentions', async () => {
		const db = content();
		await saveMessage(db, 'villart', message('m1', NOW));
		await saveMessage(db, 'villart', message('m2', later(1_000)));
		await saveMessage(db, 'atelier', message('m3', later(2_000)));
		const messages = await recentMessages(db, 'villart', later(5_000));
		expect(messages.map((entry) => entry.id)).toEqual(['m1', 'm2']);
		expect(messages[0].mentions).toEqual(['noah']);
	});

	it('oublie les messages de plus de 7 jours', async () => {
		const db = content();
		await saveMessage(db, 'villart', message('ancien', NOW));
		await saveMessage(db, 'villart', message('neuf', later(8 * 24 * 3_600_000)));
		const count = db.raw.prepare(`SELECT COUNT(*) AS n FROM site_messages`).get() as { n: number };
		expect(count.n).toBe(1);
	});

	it('limite les messages d’un compte sur une courte fenêtre, site par site', async () => {
		const db = content();
		for (let index = 0; index < FALLBACK_SAY_LIMIT.count; index += 1) await saveMessage(db, 'villart', message(`m${index}`, later(index * 1_000)));
		expect(await messageRateLimited(db, 'villart', 'ana', later(10_000))).toBe(true);
		expect(await messageRateLimited(db, 'villart', 'noah', later(10_000))).toBe(false);
		expect(await messageRateLimited(db, 'atelier', 'ana', later(10_000))).toBe(false);
		expect(await messageRateLimited(db, 'villart', 'ana', later(FALLBACK_SAY_LIMIT.windowMs + 10_000))).toBe(false);
	});
});

describe('présence sans salle temps réel', () => {
	const tab = { clientId: 'tab-ana-1', userId: 'ana', name: 'Ana', path: '/app/sites/villart', label: 'Tableau de bord', idle: false };

	it('liste les onglets signalés et oublie ceux qui se taisent', async () => {
		const db = content();
		await signalPresence(db, 'villart', tab, NOW);
		const people = await signalPresence(db, 'villart', { ...tab, clientId: 'tab-noah-1', userId: 'noah', name: 'Noah' }, later(30_000));
		expect(people.map((person) => person.userId)).toEqual(['ana', 'noah']);
		const afterSilence = await signalPresence(db, 'villart', { ...tab, clientId: 'tab-noah-1', userId: 'noah', name: 'Noah' }, later(110_000));
		expect(afterSilence.map((person) => person.userId)).toEqual(['noah']);
	});

	it('retire un onglet qui part, et un compte ne prend pas l’onglet d’un autre', async () => {
		const db = content();
		await signalPresence(db, 'villart', tab, NOW);
		const hijack = await signalPresence(db, 'villart', { ...tab, userId: 'noah', name: 'Noah', path: '/piege' }, NOW);
		expect(hijack).toEqual([expect.objectContaining({ userId: 'ana', path: '/app/sites/villart' })]);
		const left = await signalPresence(db, 'villart', { ...tab, leave: true }, NOW);
		expect(left).toEqual([]);
	});

	it('n’enregistre pas plus d’onglets par compte que la limite, mais garde ceux qui existent à jour', async () => {
		const db = content();
		for (let index = 0; index < MAX_TABS_PER_ACCOUNT + 3; index += 1) await signalPresence(db, 'villart', { ...tab, clientId: `tab-ana-${index}` }, NOW);
		const people = await signalPresence(db, 'villart', { ...tab, clientId: 'tab-ana-0', label: 'Pages' }, later(1_000));
		expect(people).toHaveLength(MAX_TABS_PER_ACCOUNT);
		expect(people.find((person) => person.clientId === 'tab-ana-0')?.label).toBe('Pages');
		const noah = await signalPresence(db, 'villart', { ...tab, clientId: 'tab-noah-1', userId: 'noah', name: 'Noah' }, later(2_000));
		expect(noah).toHaveLength(MAX_TABS_PER_ACCOUNT + 1);
	});
});

describe('assistants actifs', () => {
	it('nomme l’assistant, son compte et la page, et oublie ceux qui se sont tus', async () => {
		const db = content();
		db.raw.exec(`INSERT INTO sites (id, user_id, name, slug) VALUES ('villart', 'ana', 'Villart', 'villart');
			INSERT INTO pages (id, site_id, title, slug) VALUES ('accueil', 'villart', 'Accueil', 'accueil');`);
		await grantSite(db, { userId: 'ana', clientId: 'claude' }, 'villart', 'ana');
		await grantSite(db, { userId: 'noah', clientId: 'cursor' }, 'villart', 'noah');
		await noteAssistantActivity(db, { userId: 'ana', clientId: 'claude' }, 'villart', { action: 'edit', pageId: 'accueil' }, NOW);
		await noteAssistantActivity(db, { userId: 'noah', clientId: 'cursor' }, 'villart', { action: 'read', pageId: null }, later(-3 * 60_000));
		const active = await activeAssistants({ content: db, auth: auth() }, 'villart', later(10_000));
		expect(active).toEqual([
			{ clientId: 'claude', ownerId: 'ana', ownerName: 'Ana', name: 'Claude', action: 'edit', pageId: 'accueil', pageTitle: 'Accueil', at: NOW.toISOString() }
		]);
	});
});
