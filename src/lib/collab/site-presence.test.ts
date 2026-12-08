import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// Vitest ne compile pas les runes : `$state` devient une valeur simple, la logique reste la même.
(globalThis as unknown as { $state: <T>(value: T) => T }).$state = (value) => value;
const { SitePresence } = await import('./site-presence.svelte');

class FakeSocket {
	static OPEN = 1;
	static last: FakeSocket | null = null;
	readyState = 0;
	sent: string[] = [];
	private listeners = new Map<string, Array<(event: unknown) => void>>();
	constructor(readonly url: string) {
		FakeSocket.last = this;
	}
	addEventListener(name: string, listener: (event: unknown) => void) {
		this.listeners.set(name, [...(this.listeners.get(name) ?? []), listener]);
	}
	send(text: string) {
		this.sent.push(text);
	}
	close() {
		this.readyState = 3;
	}
	emit(name: string, event: unknown = {}) {
		for (const listener of this.listeners.get(name) ?? []) listener(event);
	}
	open() {
		this.readyState = FakeSocket.OPEN;
		this.emit('open');
	}
	receive(message: unknown) {
		this.emit('message', { data: JSON.stringify(message) });
	}
}

const target = () => ({ addEventListener: vi.fn(), removeEventListener: vi.fn() });

beforeEach(() => {
	FakeSocket.last = null;
	vi.stubGlobal('WebSocket', FakeSocket);
	vi.stubGlobal('window', target());
	vi.stubGlobal('document', { ...target(), visibilityState: 'visible' });
	vi.stubGlobal('location', { protocol: 'https:', host: 'site.test' });
	vi.stubGlobal('localStorage', { getItem: () => null, setItem: vi.fn() });
	vi.stubGlobal(
		'fetch',
		vi.fn(async () => new Response(JSON.stringify({ live: true, you: 'u1', members: [] }), { headers: { 'content-type': 'application/json' } }))
	);
});

afterEach(() => {
	vi.unstubAllGlobals();
});

async function liveSession() {
	const presence = new SitePresence('site-1');
	await presence.start();
	const socket = FakeSocket.last as FakeSocket;
	return { presence, socket };
}

describe('présence du site, connexion en direct', () => {
	it('ne signale aucun écran tant que l’onglet n’a pas dit où il est', async () => {
		const { presence, socket } = await liveSession();
		socket.open();
		expect(socket.sent.filter((text) => text.includes('"where"'))).toEqual([]);

		presence.where('/admin/extensions', 'Extensions');
		expect(JSON.parse(socket.sent.at(-1) as string)).toMatchObject({ type: 'where', path: '/admin/extensions' });
		presence.stop();
	});

	it('un refus de la salle hors d’un envoi n’affiche pas d’erreur de message', async () => {
		const { presence, socket } = await liveSession();
		socket.open();
		socket.receive({ type: 'rejected', reason: 'invalid' });
		expect(presence.sendError).toBeNull();

		expect(presence.say('Bonjour')).toBe(true);
		socket.receive({ type: 'rejected', reason: 'rate' });
		expect(presence.sendError).toBe('rate');
		presence.stop();
	});
});
