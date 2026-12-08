import { beforeEach, describe, expect, it } from 'vitest';
import { CLOSE_FLOODED, CLOSE_FORBIDDEN, CLOSE_UNAUTHORIZED } from '#lib/collab/protocol.js';
import type { AssistantPresence, SiteMessage, SiteServerMessage } from '#lib/collab/site-protocol.js';
import type { SiteRole } from '#lib/utils/site-roles.js';
import { MAX_SITE_PEERS, SAY_RATE_BURST, SITE_RATE_BURST, SiteRoomCore, parseSiteClientMessage, type SiteRoomSocket, type SiteRoomStore, type SiteSocketState } from './site-room-core';

class FakeSocket implements SiteRoomSocket {
	sent: SiteServerMessage[] = [];
	closed: { code: number; reason: string } | null = null;
	private state: SiteSocketState | null = null;
	send(raw: string) {
		this.sent.push(JSON.parse(raw) as SiteServerMessage);
	}
	close(code: number, reason: string) {
		this.closed = { code, reason };
		this.state = null;
	}
	getState() {
		return this.state;
	}
	setState(state: SiteSocketState) {
		this.state = state;
	}
	of<T extends SiteServerMessage['type']>(type: T): Extract<SiteServerMessage, { type: T }>[] {
		return this.sent.filter((message) => message.type === type) as Extract<SiteServerMessage, { type: T }>[];
	}
}

const CLAUDE: AssistantPresence = {
	clientId: 'claude',
	ownerId: 'ana',
	ownerName: 'Ana',
	name: 'Claude',
	action: 'edit',
	pageId: 'accueil',
	pageTitle: 'Accueil',
	at: '2026-12-04T10:00:00.000Z'
};

let time: number;
let ids: number;
let sockets: FakeSocket[];
let saved: SiteMessage[];
let roles: Map<string, SiteRole | null>;
let assistants: AssistantPresence[];
let room: SiteRoomCore;

const store: SiteRoomStore = {
	roleOf: async (_siteId, userId) => roles.get(userId) ?? null,
	messages: async () => saved,
	saveMessage: async (_siteId, message) => {
		saved.push(message);
	},
	assistants: async () => assistants
};

async function join(userId: string, name = userId): Promise<FakeSocket> {
	const socket = new FakeSocket();
	sockets.push(socket);
	await room.join(socket, { clientId: `tab-${sockets.length}`, userId, name, path: '/', label: '', idle: false, sessionExpiresAt: time + 3_600_000 });
	return socket;
}

beforeEach(() => {
	time = Date.parse('2026-12-04T10:00:00.000Z');
	ids = 0;
	sockets = [];
	saved = [];
	roles = new Map<string, SiteRole | null>([
		['ana', 'owner'],
		['noah', 'author']
	]);
	assistants = [];
	room = new SiteRoomCore('villart', store, () => sockets.filter((socket) => socket.getState() !== null), {
		now: () => time,
		newId: () => `message-${++ids}`
	});
});

describe('salle d’un site', () => {
	it('accueille un onglet avec qui est là, les assistants actifs et les messages, et prévient les autres', async () => {
		assistants = [CLAUDE];
		const ana = await join('ana', 'Ana');
		const noah = await join('noah', 'Noah');
		const init = noah.of('init')[0];
		expect(init.people.map((person) => person.name)).toEqual(['Ana', 'Noah']);
		expect(init.assistants).toEqual([CLAUDE]);
		expect(init.you.userId).toBe('noah');
		expect(ana.of('people').at(-1)?.people).toHaveLength(2);
	});

	it('suit l’écran ouvert par chacun, y compris les écrans reliés et les pages publiques du site', async () => {
		const ana = await join('ana');
		const noah = await join('noah');
		for (const [path, label] of [
			['/app/sites/villart/pages', 'Pages'],
			['/admin/catalogue', 'Catalogue'],
			['/', 'Accueil'],
			['/blog/nouvel-article', 'Nouvel article']
		] as const) {
			await room.receive(noah, JSON.stringify({ type: 'where', path, label, idle: false }));
			const seen = ana.of('people').at(-1)?.people.find((person) => person.userId === 'noah');
			expect(seen).toMatchObject({ path, label, idle: false });
		}
	});

	it('refuse une adresse qu’on ne peut pas rejoindre', async () => {
		const noah = await join('noah');
		const paths = [
			'https://ailleurs.example/piege',
			'//ailleurs.example',
			'javascript:alert(1)',
			'/a b',
			'/logout',
			'/login',
			'/api/auth/sign-out',
			'/admin/login',
			'/app/sites/atelier/pages'
		];
		for (const path of paths) {
			await room.receive(noah, JSON.stringify({ type: 'where', path, label: 'x', idle: false }));
		}
		expect(noah.of('rejected')).toHaveLength(paths.length);
		expect(noah.getState()?.path).toBe('/');
	});

	it('enregistre et diffuse un message, sans se mentionner soi-même', async () => {
		const ana = await join('ana', 'Ana');
		const noah = await join('noah', 'Noah');
		await room.receive(ana, JSON.stringify({ type: 'say', body: '  Je prends   la page Contact @Noah ', mentions: ['noah', 'ana', 'noah'] }));
		expect(saved).toHaveLength(1);
		expect(saved[0]).toMatchObject({ userId: 'ana', name: 'Ana', body: 'Je prends la page Contact @Noah', mentions: ['noah'] });
		expect(noah.of('said')[0].message.id).toBe('message-1');
		expect(ana.of('said')).toHaveLength(1);
	});

	it('refuse un message vide ou trop long', async () => {
		const ana = await join('ana');
		await room.receive(ana, JSON.stringify({ type: 'say', body: '   ', mentions: [] }));
		await room.receive(ana, JSON.stringify({ type: 'say', body: 'x'.repeat(501), mentions: [] }));
		expect(saved).toHaveLength(0);
		expect(ana.of('rejected')).toEqual([
			{ type: 'rejected', reason: 'invalid' },
			{ type: 'rejected', reason: 'invalid' }
		]);
	});

	it('freine les messages écrits sans fermer la connexion', async () => {
		const ana = await join('ana');
		for (let index = 0; index < SAY_RATE_BURST + 1; index++) await room.receive(ana, JSON.stringify({ type: 'say', body: `n°${index}`, mentions: [] }));
		expect(saved).toHaveLength(SAY_RATE_BURST);
		expect(ana.of('rejected').at(-1)).toEqual({ type: 'rejected', reason: 'rate' });
		expect(ana.closed).toBeNull();
		time += 3_000;
		await room.receive(ana, JSON.stringify({ type: 'say', body: 'après une pause', mentions: [] }));
		expect(saved).toHaveLength(SAY_RATE_BURST + 1);
	});

	it('ferme la connexion d’un onglet qui inonde la salle', async () => {
		const ana = await join('ana');
		for (let index = 0; index <= SITE_RATE_BURST; index++) await room.receive(ana, JSON.stringify({ type: 'where', path: '/app/sites/villart', label: '', idle: false }));
		expect(ana.closed?.code).toBe(CLOSE_FLOODED);
	});

	it('ferme la connexion quand la session expire ou que le rôle est retiré', async () => {
		const ana = await join('ana');
		const noah = await join('noah');
		roles.set('noah', null);
		time += 61_000;
		await room.receive(noah, JSON.stringify({ type: 'where', path: '/app/sites/villart', label: '', idle: true }));
		expect(noah.closed?.code).toBe(CLOSE_FORBIDDEN);
		time += 3_600_000;
		await room.receive(ana, JSON.stringify({ type: 'where', path: '/app/sites/villart', label: '', idle: true }));
		expect(ana.closed?.code).toBe(CLOSE_UNAUTHORIZED);
	});

	it('envoie la liste des assistants quand l’un d’eux agit, seulement si quelqu’un écoute', async () => {
		let reads = 0;
		const counting: SiteRoomStore = { ...store, assistants: async () => (reads++, assistants) };
		room = new SiteRoomCore('villart', counting, () => sockets.filter((socket) => socket.getState() !== null), { now: () => time, newId: () => 'id' });
		await room.refreshAssistants();
		expect(reads).toBe(0);
		const ana = await join('ana');
		assistants = [CLAUDE];
		await room.refreshAssistants();
		expect(ana.of('assistants').at(-1)?.assistants).toEqual([CLAUDE]);
	});

	it('annonce un départ', async () => {
		const ana = await join('ana');
		const noah = await join('noah');
		expect(room.snapshotPeople().map((person) => person.userId)).toEqual(['ana', 'noah']);
		noah.close(1000, 'closed');
		await room.leave();
		expect(ana.of('people').at(-1)?.people.map((person) => person.userId)).toEqual(['ana']);
		expect(room.snapshotPeople().map((person) => person.userId)).toEqual(['ana']);
	});

	it('se dit pleine au-delà du plafond', async () => {
		for (let index = 0; index < MAX_SITE_PEERS; index++) await join('ana');
		expect(room.isFull()).toBe(true);
	});

	it('ignore un message illisible ou trop gros', () => {
		expect(parseSiteClientMessage('pas du json', 'villart')).toBeNull();
		expect(parseSiteClientMessage(JSON.stringify({ type: 'say', body: 'x'.repeat(5_000), mentions: [] }), 'villart')).toBeNull();
		expect(parseSiteClientMessage(JSON.stringify({ type: 'say', body: 'ok', mentions: Array(11).fill('a') }), 'villart')).toBeNull();
		expect(parseSiteClientMessage(JSON.stringify({ type: 'where', path: '/admin', label: 'App', idle: false }), 'villart')).toEqual({
			type: 'where',
			path: '/admin',
			label: 'App',
			idle: false
		});
	});
});
