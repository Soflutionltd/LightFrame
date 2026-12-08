import { beforeEach, describe, expect, it } from 'vitest';
import type { RoomDoc } from '#lib/collab/ops.js';
import { CLOSE_FLOODED, CLOSE_FORBIDDEN, CLOSE_GONE, CLOSE_UNAUTHORIZED, type ServerMessage } from '#lib/collab/protocol.js';
import type { Page, PageContent, UpdatePagePayload } from '#lib/types/page.js';
import type { Block } from '#lib/types/widget.js';
import type { SiteRole } from '#lib/utils/site-roles.js';
import {
	FLUSH_IDLE_MS,
	GUEST_MS,
	FLUSH_MAX_MS,
	MAX_CONTENT_CHARS,
	MAX_PEERS,
	RATE_MESSAGES_BURST,
	RATE_MESSAGES_PER_S,
	RoomBlockLocked,
	RoomConflict,
	RoomCore,
	parseClientMessage,
	parseServerEdits,
	type RoomSocket,
	type RoomStore,
	type SocketState
} from './room-core';

function text(id: string, content: string): Block {
	return { id, component: 'Text', props: { content }, styles: {} };
}

/** Bloc tel qu'une API ou un ancien contenu peut l'écrire : sans identifiant. */
function withoutId(content: string): Block {
	return { component: 'Text', props: { content }, styles: {} } as unknown as Block;
}

class FakeSocket implements RoomSocket {
	sent: ServerMessage[] = [];
	closed: { code: number; reason: string } | null = null;
	private state: SocketState | null = null;

	send(raw: string) {
		this.sent.push(JSON.parse(raw) as ServerMessage);
	}
	close(code: number, reason: string) {
		this.closed = { code, reason };
		this.state = null;
	}
	getState() {
		return this.state;
	}
	setState(state: SocketState) {
		this.state = state;
	}
	of<T extends ServerMessage['type']>(type: T): Extract<ServerMessage, { type: T }>[] {
		return this.sent.filter((message) => message.type === type) as Extract<ServerMessage, { type: T }>[];
	}
}

class FakeClock {
	time = 1_000_000;
	private timers: { at: number; run: () => void }[] = [];
	now = () => this.time;
	setTimer = (run: () => void, delayMs: number) => {
		const timer = { at: this.time + delayMs, run };
		this.timers.push(timer);
		return timer;
	};
	clearTimer = (handle: unknown) => {
		this.timers = this.timers.filter((timer) => timer !== handle);
	};
	/** Avance le temps et laisse finir les enregistrements déclenchés. */
	async advance(ms: number) {
		this.time += ms;
		const due = this.timers.filter((timer) => timer.at <= this.time);
		this.timers = this.timers.filter((timer) => timer.at > this.time);
		for (const timer of due) timer.run();
		await new Promise((resolve) => setTimeout(resolve, 0));
	}
}

class FakeStore implements RoomStore {
	page: (RoomDoc & { revision: number }) | null = {
		blocks: [text('a', 'un'), text('b', 'deux')],
		title: 'Accueil',
		slug: '',
		seo: {},
		is_homepage: true,
		revision: 3
	};
	saves: { fields: UpdatePagePayload; editorIds: string[] }[] = [];
	recoveries: { content: PageContent; userId: string }[] = [];
	roles = new Map<string, SiteRole>([
		['ana', 'editor'],
		['noah', 'author']
	]);
	failNextSave = false;
	loads = 0;

	async load() {
		this.loads += 1;
		if (!this.page) return null;
		const { revision, ...doc } = this.page;
		return { doc: structuredClone(doc), revision };
	}
	async save(_pageId: string, fields: UpdatePagePayload, editorIds: string[]) {
		if (this.failNextSave) {
			this.failNextSave = false;
			throw new Error('base indisponible');
		}
		if (!this.page) throw new Error('page absente');
		this.saves.push({ fields, editorIds });
		this.page = {
			...this.page,
			...(fields.content ? { blocks: fields.content.blocks } : {}),
			...(fields.title !== undefined ? { title: fields.title } : {}),
			revision: this.page.revision + 1
		};
		return { revision: this.page.revision } as Page;
	}
	async saveRecovery(_pageId: string, content: PageContent, userId: string) {
		this.recoveries.push({ content, userId });
	}
	async roleOf(_pageId: string, userId: string) {
		return this.roles.get(userId) ?? null;
	}
}

describe('salle de page', () => {
	let store: FakeStore;
	let clock: FakeClock;
	let sockets: FakeSocket[];
	let room: RoomCore;

	async function join(userId: string, clientId = `${userId}-tab`): Promise<FakeSocket> {
		const socket = new FakeSocket();
		sockets.push(socket);
		await room.join(socket, { clientId, userId, name: userId, sessionExpiresAt: clock.time + 3_600_000 });
		return socket;
	}

	function edit(seq: number, id: string, content: string): string {
		return JSON.stringify({ type: 'edits', seq, edits: [{ t: 'set', id, field: 'props', key: 'content', value: content }] });
	}

	beforeEach(() => {
		store = new FakeStore();
		clock = new FakeClock();
		sockets = [];
		room = new RoomCore('page-1', store, () => sockets.filter((socket) => !socket.closed), clock);
	});

	async function watch(expiresIn = 3_600_000): Promise<FakeSocket> {
		const socket = new FakeSocket();
		sockets.push(socket);
		await room.join(socket, { clientId: `watch-${sockets.length}`, userId: 'viewer', name: 'viewer', sessionExpiresAt: clock.time + expiresIn, viewer: true });
		return socket;
	}

	it('un aperçu reçoit la page et les modifications, sans apparaître parmi les présents', async () => {
		const ana = await join('ana');
		const viewer = await watch();

		expect(viewer.of('init')[0].doc.blocks).toHaveLength(2);
		expect(viewer.of('init')[0].peers).toEqual([]);
		expect(ana.of('presence').at(-1)?.peers.map((peer) => peer.userId) ?? ['ana']).toEqual(['ana']);

		await room.receive(ana, edit(1, 'a', 'vu en direct'));
		const [seen] = viewer.of('edits');
		expect(seen.edits).toHaveLength(1);
		expect(seen.userId).toBe('');
		expect(seen.from).toBe('server');
		expect(viewer.of('presence')).toHaveLength(0);
	});

	it('un aperçu ne peut rien écrire', async () => {
		await join('ana');
		const viewer = await watch();
		await room.receive(viewer, edit(1, 'a', 'forcé'));
		expect(viewer.closed).toBeTruthy();
		expect(store.page?.blocks[0].props.content).toBe('un');
	});

	it('un aperçu dont le lien a expiré est coupé à la modification suivante', async () => {
		const ana = await join('ana');
		const viewer = await watch(1_000);
		clock.time += 2_000;
		await room.receive(ana, edit(1, 'a', 'après expiration'));
		expect(viewer.closed).toBeTruthy();
		expect(viewer.of('edits')).toHaveLength(0);
	});

	it('un aperçu seul voit les écritures d’un assistant sans que la salle reparte de zéro', async () => {
		const viewer = await watch();
		const epoch = viewer.of('init')[0].epoch;
		await room.applyEdits([{ t: 'set', id: 'a', field: 'props', key: 'content', value: 'par l’assistant' }], 'ana');
		const [seen] = viewer.of('edits');
		expect(seen.epoch).toBe(epoch);
		expect(seen.edits).toHaveLength(1);
	});

	it('un aperçu apprend que les commentaires ont changé, sans rien d’autre', async () => {
		const ana = await join('ana');
		const viewer = await watch();
		await room.announceComments();
		expect(ana.of('comments')).toHaveLength(1);
		expect(viewer.of('comments')).toEqual([{ type: 'comments' }]);
		expect(viewer.of('presence')).toHaveLength(0);
	});

	it('envoie la page et les personnes présentes à l’arrivée', async () => {
		const ana = await join('ana');
		const noah = await join('noah');

		const [init] = noah.of('init');
		expect(init.revision).toBe(3);
		expect(init.doc.blocks.map((block) => block.props.content)).toEqual(['un', 'deux']);
		expect(init.peers.map((peer) => peer.userId)).toEqual(['ana', 'noah']);
		expect(init.you.userId).toBe('noah');
		expect(ana.of('presence').at(-1)?.peers).toHaveLength(2);
	});

	it('diffuse une modification à tout le monde, auteur compris, dans l’ordre d’arrivée', async () => {
		const ana = await join('ana');
		const noah = await join('noah');
		await room.receive(ana, edit(1, 'a', 'Ana'));
		await room.receive(noah, edit(1, 'a', 'Noah'));

		for (const socket of [ana, noah]) {
			const received = socket.of('edits');
			expect(received.map((message) => [message.from, message.seq, message.n])).toEqual([
				['ana-tab', 1, 1],
				['noah-tab', 1, 2]
			]);
		}
		// La dernière arrivée gagne sur la même propriété.
		const late = await join('ana', 'ana-autre-onglet');
		expect(late.of('init')[0].doc.blocks[0].props.content).toBe('Noah');
	});

	it('accuse réception à l’auteur seul quand une modification ne change rien', async () => {
		const ana = await join('ana');
		const noah = await join('noah');
		await room.receive(ana, edit(1, 'a', 'un'));
		expect(ana.of('edits')).toHaveLength(1);
		expect(ana.of('edits')[0].edits).toEqual([]);
		expect(noah.of('edits')).toHaveLength(0);
	});

	it('enregistre en base après un silence, en nommant tous les auteurs', async () => {
		const ana = await join('ana');
		const noah = await join('noah');
		await room.receive(ana, edit(1, 'a', 'Ana'));
		await room.receive(noah, edit(1, 'b', 'Noah'));
		expect(store.saves).toHaveLength(0);

		await clock.advance(FLUSH_IDLE_MS);
		expect(store.saves).toHaveLength(1);
		expect(store.saves[0].editorIds).toEqual(['ana', 'noah']);
		expect(Object.keys(store.saves[0].fields)).toEqual(['content']);
		expect(ana.of('saved').at(-1)).toMatchObject({ n: 2, revision: 4 });
	});

	it('enregistre quand même pendant une frappe ininterrompue', async () => {
		const ana = await join('ana');
		for (let seq = 1; seq <= 12; seq++) {
			await room.receive(ana, edit(seq, 'a', `frappe ${seq}`));
			await clock.advance(1_000);
		}
		expect(store.saves.length).toBeGreaterThanOrEqual(1);
		expect(FLUSH_MAX_MS).toBeLessThan(12_000);
	});

	it('n’écrit que les champs modifiés', async () => {
		const ana = await join('ana');
		await room.receive(ana, JSON.stringify({ type: 'edits', seq: 1, edits: [{ t: 'page', field: 'title', value: 'Contact' }] }));
		await room.flush();
		expect(store.saves[0].fields).toEqual({ title: 'Contact' });
	});

	it('garde tout à enregistrer et prévient quand la base échoue, puis réessaie', async () => {
		const ana = await join('ana');
		await room.receive(ana, edit(1, 'a', 'Ana'));
		store.failNextSave = true;
		await clock.advance(FLUSH_IDLE_MS);
		expect(ana.of('save_failed')).toHaveLength(1);
		expect(store.saves).toHaveLength(0);

		await clock.advance(5_000);
		expect(store.saves).toHaveLength(1);
		expect(store.saves[0].fields.content?.blocks[0].props.content).toBe('Ana');
	});

	it('enregistre tout de suite quand la dernière personne part', async () => {
		const ana = await join('ana');
		await room.receive(ana, edit(1, 'a', 'Ana'));
		ana.close(1000, 'parti');
		await room.leave();
		expect(store.saves).toHaveLength(1);
	});

	it('relit la base quand la salle est vide, pas quand quelqu’un y travaille', async () => {
		const ana = await join('ana');
		store.page = { ...store.page!, blocks: [text('a', 'écrit ailleurs')], revision: 9 };
		const noah = await join('noah');
		expect(noah.of('init')[0].doc.blocks[0].props.content).toBe('un');

		for (const socket of [ana, noah]) socket.close(1000, 'parti');
		await room.leave();
		const back = await join('ana');
		expect(back.of('init')[0].doc.blocks[0].props.content).toBe('écrit ailleurs');
		expect(back.of('init')[0].revision).toBe(9);
	});

	it('montre le bloc sélectionné par chacun', async () => {
		const ana = await join('ana');
		const noah = await join('noah');
		await room.receive(noah, JSON.stringify({ type: 'presence', block: 'b' }));
		const peers = ana.of('presence').at(-1)!.peers;
		expect(peers.find((peer) => peer.userId === 'noah')?.block).toBe('b');
	});

	it('garde le brouillon dans l’historique avant de supprimer le bloc où quelqu’un d’autre travaille', async () => {
		const ana = await join('ana');
		const noah = await join('noah');
		// Ana a la main sur b ; Noah l'a seulement sélectionné.
		await room.receive(ana, JSON.stringify({ type: 'presence', block: 'b' }));
		await room.receive(noah, JSON.stringify({ type: 'presence', block: 'b' }));
		await room.receive(ana, JSON.stringify({ type: 'edits', seq: 1, edits: [{ t: 'remove', id: 'b' }] }));

		expect(store.recoveries).toHaveLength(1);
		expect(store.recoveries[0].userId).toBe('noah');
		expect(store.recoveries[0].content.blocks.map((block) => block.id)).toEqual(['a', 'b']);
	});

	it('ne garde rien quand on supprime son propre bloc', async () => {
		const ana = await join('ana');
		await room.receive(ana, JSON.stringify({ type: 'presence', block: 'b' }));
		await room.receive(ana, JSON.stringify({ type: 'edits', seq: 1, edits: [{ t: 'remove', id: 'b' }] }));
		expect(store.recoveries).toHaveLength(0);
	});

	it('refuse un message illisible sans toucher à la page', async () => {
		const ana = await join('ana');
		await room.receive(ana, '{"type":"edits","seq":1,"edits":[{"t":"set","id":"a","field":"props"}]}');
		await room.receive(ana, 'pas du json');
		expect(ana.of('rejected')).toHaveLength(2);
		expect(ana.of('edits')).toHaveLength(0);
	});

	it('dit quel lot est refusé, même quand le message est illisible ou trop long', async () => {
		const ana = await join('ana');
		await room.receive(ana, JSON.stringify({ type: 'edits', seq: 7, edits: [{ t: 'page', field: 'title', value: 'x'.repeat(501) }] }));
		await room.receive(ana, `{"type":"edits","seq":8,"edits":"${'x'.repeat(1_000_001)}"}`);
		expect(ana.of('rejected')).toEqual([
			{ type: 'rejected', seq: 7, reason: 'invalid' },
			{ type: 'rejected', seq: 8, reason: 'too_large' }
		]);
	});

	it('refuse un bloc inséré dont un identifiant est repris dans son propre contenu', async () => {
		const ana = await join('ana');
		const twin = { id: 's', component: 'Section', props: {}, styles: {}, children: [text('s', 'jumeau')] };
		await room.receive(ana, JSON.stringify({ type: 'edits', seq: 1, edits: [{ t: 'insert', parent: null, index: 0, block: twin }] }));
		expect(ana.of('rejected')).toEqual([{ type: 'rejected', seq: 1, reason: 'invalid' }]);
	});

	it('refuse une imbrication sans fin sans tomber', async () => {
		const ana = await join('ana');
		const deep = `${'{"id":"n","component":"Section","children":['.repeat(3_000)}${']}'.repeat(3_000)}`;
		await room.receive(ana, `{"type":"edits","seq":2,"edits":[{"t":"insert","parent":null,"index":0,"block":${deep}}]}`);
		expect(ana.of('rejected')).toEqual([{ type: 'rejected', seq: 2, reason: 'invalid' }]);
		await room.receive(ana, edit(3, 'a', 'toujours là'));
		expect(ana.of('edits')).toHaveLength(1);
	});

	it('enregistre avant d’accueillir un arrivant : il part d’un état sauvegardé', async () => {
		const ana = await join('ana');
		await room.receive(ana, edit(1, 'a', 'Ana'));
		const noah = await join('noah');
		const init = noah.of('init')[0];
		expect(store.saves).toHaveLength(1);
		expect(init.n).toBe(init.savedN);
		expect(init.doc.blocks[0].props.content).toBe('Ana');
	});

	it('donne un identifiant aux blocs d’une page écrite sans identifiants', async () => {
		store.page = { ...store.page!, blocks: [withoutId('x'), text('a', 'un'), text('a', 'double')] };
		const ana = await join('ana');
		const ids = ana.of('init')[0].doc.blocks.map((block) => block.id);
		expect(ids).toHaveLength(3);
		expect(new Set(ids).size).toBe(3);
		expect(ids.every((id) => typeof id === 'string' && id.length > 0)).toBe(true);
	});

	it('refuse une modification qui ferait dépasser la taille maximale', async () => {
		const ana = await join('ana');
		const half = 'x'.repeat(MAX_CONTENT_CHARS / 2);
		await room.receive(ana, edit(1, 'a', half));
		await room.receive(ana, edit(2, 'b', half));
		expect(ana.of('rejected')).toEqual([{ type: 'rejected', seq: 2, reason: 'too_large' }]);
		const late = await join('noah');
		expect(late.of('init')[0].doc.blocks[1].props.content).toBe('deux');
	});

	it('ferme la connexion d’un compte dont le rôle a été retiré', async () => {
		const noah = await join('noah');
		store.roles.delete('noah');
		await clock.advance(61_000);
		await room.receive(noah, edit(1, 'a', 'interdit'));
		expect(noah.closed?.code).toBe(CLOSE_FORBIDDEN);
		expect(store.saves).toHaveLength(0);
	});

	it('ferme la connexion quand la session a expiré', async () => {
		const ana = await join('ana');
		await clock.advance(3_600_001);
		await room.receive(ana, edit(1, 'a', 'trop tard'));
		expect(ana.closed?.code).toBe(CLOSE_UNAUTHORIZED);
	});

	it('ferme la connexion quand la page n’existe pas', async () => {
		store.page = null;
		const ana = await join('ana');
		expect(ana.closed?.code).toBe(CLOSE_GONE);
	});

	it('ferme la connexion d’un compte qui inonde la salle, sans gêner les autres', async () => {
		const ana = await join('ana');
		const noah = await join('noah');
		const presence = JSON.stringify({ type: 'presence', block: 'a' });
		for (let sent = 0; sent < RATE_MESSAGES_BURST; sent++) await room.receive(noah, presence);
		expect(noah.closed).toBeNull();

		await room.receive(noah, edit(1, 'a', 'de trop'));
		expect(noah.closed?.code).toBe(CLOSE_FLOODED);
		expect(ana.of('edits')).toHaveLength(0);

		await room.receive(ana, edit(1, 'b', 'Ana continue'));
		expect(ana.closed).toBeNull();
		expect(ana.of('edits')).toHaveLength(1);
	});

	it('garde la réserve épuisée à la reconnexion, puis la rend avec le temps', async () => {
		const noah = await join('noah');
		const presence = JSON.stringify({ type: 'presence', block: 'a' });
		for (let sent = 0; sent <= RATE_MESSAGES_BURST; sent++) await room.receive(noah, presence);
		expect(noah.closed?.code).toBe(CLOSE_FLOODED);

		const again = await join('noah', 'noah-tab-2');
		await room.receive(again, edit(1, 'a', 'trop tôt'));
		expect(again.closed?.code).toBe(CLOSE_FLOODED);

		await clock.advance(1_000);
		const later = await join('noah', 'noah-tab-3');
		for (let sent = 1; sent <= RATE_MESSAGES_PER_S; sent++) await room.receive(later, edit(sent, 'a', `texte ${sent}`));
		expect(later.closed).toBeNull();
		expect(later.of('edits')).toHaveLength(RATE_MESSAGES_PER_S);
	});

	it('compte aussi la taille des messages, même illisibles', async () => {
		const noah = await join('noah');
		const heavy = 'x'.repeat(1_000_001);
		for (let sent = 0; sent < 7; sent++) await room.receive(noah, heavy);
		expect(noah.closed).toBeNull();
		expect(noah.of('rejected')).toHaveLength(7);
		await room.receive(noah, heavy);
		expect(noah.closed?.code).toBe(CLOSE_FLOODED);
	});

	it('annonce une salle pleine', async () => {
		for (let index = 0; index < MAX_PEERS; index++) await join('ana', `onglet-${index}`);
		expect(room.isFull()).toBe(true);
	});

	describe('écritures venues du serveur', () => {
		it('applique des opérations d’assistant sans défaire ce qu’un éditeur n’a pas encore enregistré', async () => {
			const ana = await join('ana');
			await room.receive(ana, JSON.stringify({ type: 'edits', seq: 1, edits: [{ t: 'set', id: 'b', field: 'props', key: 'content', value: 'par Ana' }] }));
			const done = await room.applyEdits([{ t: 'set', id: 'a', field: 'props', key: 'content', value: 'par assistant' }], 'noah', {
				clientId: 'claude',
				name: 'Claude',
				block: 'a'
			});

			expect(done.applied).toBe(1);
			expect(store.page?.blocks.map((block) => block.props.content)).toEqual(['par assistant', 'par Ana']);
			const fromServer = ana.of('edits').filter((message) => message.from === 'server');
			expect(fromServer).toHaveLength(1);
			expect(fromServer[0].edits).toEqual([{ t: 'set', id: 'a', field: 'props', key: 'content', value: 'par assistant' }]);
		});

		it('montre l’assistant sur le bloc qu’il vient de toucher, puis le retire après un silence', async () => {
			const ana = await join('ana');
			await room.applyEdits([{ t: 'set', id: 'a', field: 'props', key: 'content', value: 'x' }], 'noah', { clientId: 'claude', name: 'Claude', block: 'a' });

			const shown = ana.of('presence').at(-1)?.peers.find((peer) => peer.clientId === 'claude');
			expect(shown).toMatchObject({ name: 'Claude', block: 'a', userId: 'assistant:claude' });

			await clock.advance(GUEST_MS + 1);
			expect(ana.of('presence').at(-1)?.peers.some((peer) => peer.clientId === 'claude')).toBe(false);
		});

		it('garde les opérations quand l’enregistrement échoue, et le dit au lieu d’échouer', async () => {
			const ana = await join('ana');
			store.failNextSave = true;
			const done = await room.applyEdits([{ t: 'insert', parent: null, index: 0, block: text('neuf', 'x') }], 'noah');

			expect(done).toMatchObject({ applied: 1, saved: false });
			expect(ana.of('edits').some((message) => message.from === 'server')).toBe(true);
			await clock.advance(FLUSH_MAX_MS);
			expect(store.page?.blocks.map((block) => block.id)).toEqual(['neuf', 'a', 'b']);
		});

		it('ne compte pas une opération dont la cible n’existe pas', async () => {
			const done = await room.applyEdits([{ t: 'remove', id: 'absent' }], 'noah');
			expect(done.applied).toBe(0);
			expect(store.saves).toHaveLength(0);
		});

		it('diffuse une écriture de l’API aux éditeurs ouverts et l’enregistre tout de suite', async () => {
			const ana = await join('ana');
			await room.applyPayload({ content: { blocks: [text('a', 'par API'), text('b', 'deux')] } }, 'noah');

			const [received] = ana.of('edits');
			expect(received.from).toBe('server');
			expect(received.edits).toEqual([{ t: 'set', id: 'a', field: 'props', key: 'content', value: 'par API' }]);
			expect(store.saves).toHaveLength(1);
			expect(store.saves[0].editorIds).toEqual(['noah']);
		});

		it('enregistre d’abord ce que les éditeurs ont écrit, puis refuse une révision périmée', async () => {
			const ana = await join('ana');
			await room.receive(ana, edit(1, 'a', 'Ana'));
			const stale = room.applyPayload({ title: 'Vieux' }, 'noah', 3);
			await expect(stale).rejects.toBeInstanceOf(RoomConflict);
			expect(store.saves).toHaveLength(1);
			expect(store.page?.title).toBe('Accueil');
		});

		it('accepte une écriture à la bonne révision', async () => {
			await room.applyPayload({ title: 'Contact' }, 'noah', 3);
			expect(store.page?.title).toBe('Contact');
		});

		it('refuse applyEdits si la révision attendue est périmée, sans rien écraser', async () => {
			const ana = await join('ana');
			await room.receive(ana, edit(1, 'a', 'Ana'));
			const stale = room.applyEdits(
				[{ t: 'set', id: 'a', field: 'props', key: 'content', value: 'Claude périmé' }],
				'assistant:noah:claude',
				undefined,
				3
			);
			await expect(stale).rejects.toBeInstanceOf(RoomConflict);
			expect(store.page?.blocks[0].props.content).toBe('Ana');
		});

		it('accepte applyEdits quand la révision attendue correspond', async () => {
			const done = await room.applyEdits(
				[{ t: 'set', id: 'a', field: 'props', key: 'content', value: 'Claude à jour' }],
				'assistant:noah:claude',
				undefined,
				3
			);
			expect(done.applied).toBe(1);
			expect(done.revision).toBe(4);
			expect(store.page?.blocks[0].props.content).toBe('Claude à jour');
		});

		it('fait suivre aux éditeurs ouverts une version restaurée en base', async () => {
			const ana = await join('ana');
			store.page = { ...store.page!, blocks: [text('a', 'restauré')], revision: 7 };
			await room.reload();

			const [received] = ana.of('edits');
			expect(received.edits).toEqual([
				{ t: 'remove', id: 'b' },
				{ t: 'set', id: 'a', field: 'props', key: 'content', value: 'restauré' }
			]);
			expect(ana.of('saved').at(-1)?.revision).toBe(7);
		});

		it('garde tous les blocs d’une écriture de l’API sans identifiants ou en double', async () => {
			const ana = await join('ana');
			const sent = [text('x', 'un'), text('x', 'deux'), withoutId('trois')];
			await room.applyPayload({ content: { blocks: sent } }, 'noah');
			const saved = store.saves.at(-1)!.fields.content!.blocks;
			expect(saved.map((block) => block.props.content)).toEqual(['un', 'deux', 'trois']);
			expect(new Set(saved.map((block) => block.id)).size).toBe(3);
			expect(ana.of('edits')).toHaveLength(1);
		});

		it('annonce une publication', async () => {
			const ana = await join('ana');
			await room.announcePublished('noah', 'Noah');
			expect(ana.of('published')).toEqual([{ type: 'published', userId: 'noah', by: 'Noah' }]);
		});
	});

	describe('main sur les blocs', () => {
		const presence = (block: string | null) => JSON.stringify({ type: 'presence', block });
		const holdsOf = (socket: FakeSocket, clientId: string) =>
			socket.of('presence').at(-1)?.peers.find((peer) => peer.clientId === clientId)?.holds;

		it('qui sélectionne un bloc libre en a la main, les autres le voient', async () => {
			const ana = await join('ana');
			const noah = await join('noah');
			await room.receive(ana, presence('a'));
			expect(holdsOf(noah, 'ana-tab')).toEqual(['a']);
			await room.receive(noah, presence('a'));
			expect(holdsOf(ana, 'noah-tab')).toEqual([]);
		});

		it('retire du lot ce qui touche le bloc d’un autre, laisse passer le reste et le dit', async () => {
			const ana = await join('ana');
			const noah = await join('noah');
			await room.receive(ana, presence('a'));
			await room.receive(
				noah,
				JSON.stringify({
					type: 'edits',
					seq: 4,
					edits: [
						{ t: 'set', id: 'a', field: 'props', key: 'content', value: 'refusé' },
						{ t: 'set', id: 'b', field: 'props', key: 'content', value: 'accepté' },
						{ t: 'remove', id: 'a' }
					]
				})
			);
			expect(noah.of('locked')).toEqual([{ type: 'locked', seq: 4, block: 'a', by: 'ana' }]);
			const echo = noah.of('edits').at(-1)!;
			expect(echo.seq).toBe(4);
			expect(echo.edits).toEqual([{ t: 'set', id: 'b', field: 'props', key: 'content', value: 'accepté' }]);
			await room.receive(ana, edit(1, 'a', 'par Ana'));
			expect(ana.of('edits').at(-1)!.edits).toHaveLength(1);
		});

		it('ne laisse pas détruire un bloc tenu en le déplaçant puis en supprimant son nouveau parent', async () => {
			const ana = await join('ana');
			const noah = await join('noah');
			await room.receive(ana, presence('a'));
			await room.receive(
				noah,
				JSON.stringify({ type: 'edits', seq: 2, edits: [{ t: 'move', id: 'a', parent: 'b', index: 0 }, { t: 'remove', id: 'b' }] })
			);
			expect(noah.of('locked')).toEqual([{ type: 'locked', seq: 2, block: 'a', by: 'ana' }]);
			expect(noah.of('edits').at(-1)!.edits).toEqual([{ t: 'move', id: 'a', parent: 'b', index: 0 }]);
		});

		it('reprendre l’identifiant d’onglet du propriétaire ne donne pas sa main', async () => {
			const ana = await join('ana');
			const intruder = await join('noah', 'ana-tab');
			await room.receive(ana, presence('a'));
			await room.receive(intruder, edit(1, 'a', 'volé'));
			expect(intruder.of('locked')).toHaveLength(1);
			expect(ana.of('edits')).toHaveLength(0);
		});

		it('prend la main seulement si le propriétaire est toujours celui qu’on a vu', async () => {
			const ana = await join('ana');
			const noah = await join('noah');
			const carol = await join('noah', 'noah-tab-2');
			await room.receive(ana, presence('a'));
			await room.receive(carol, JSON.stringify({ type: 'take', block: 'a', expected: null }));
			expect(holdsOf(ana, 'ana-tab')).toEqual(['a']);
			await room.receive(noah, JSON.stringify({ type: 'take', block: 'a', expected: 'ana-tab' }));
			expect(holdsOf(ana, 'noah-tab')).toEqual(['a']);
			expect(holdsOf(ana, 'ana-tab')).toEqual([]);
			// Carol pensait encore Ana propriétaire : refusé, elle reçoit l'état réel.
			const before = carol.of('presence').length;
			await room.receive(carol, JSON.stringify({ type: 'take', block: 'a', expected: 'ana-tab' }));
			expect(carol.of('presence').length).toBe(before + 1);
			expect(holdsOf(carol, 'noah-tab')).toEqual(['a']);
		});

		it('rend la main en changeant de sélection ou en partant, à qui a ce bloc sélectionné', async () => {
			const ana = await join('ana');
			const noah = await join('noah');
			await room.receive(ana, presence('a'));
			await room.receive(noah, presence('a'));
			await room.receive(ana, presence('b'));
			expect(holdsOf(noah, 'noah-tab')).toEqual(['a']);
			expect(holdsOf(noah, 'ana-tab')).toEqual(['b']);
			await room.receive(noah, presence('b'));
			ana.close(1000, 'parti');
			await room.leave();
			expect(holdsOf(noah, 'noah-tab')).toEqual(['b']);
		});

		it('refuse clairement un assistant sur un bloc dont quelqu’un a la main, sans rien appliquer', async () => {
			const ana = await join('ana');
			await room.receive(ana, presence('a'));
			const assistant = { clientId: 'claude', name: 'Claude', block: 'b' };
			await expect(
				room.applyEdits(
					[
						{ t: 'set', id: 'b', field: 'props', key: 'content', value: 'libre' },
						{ t: 'set', id: 'a', field: 'props', key: 'content', value: 'pris' }
					],
					'noah',
					assistant
				)
			).rejects.toEqual(new RoomBlockLocked('a', 'ana'));
			expect(ana.of('edits')).toHaveLength(0);
			await expect(room.applyPayload({ content: { blocks: [text('a', 'réécrit'), text('b', 'deux')] } }, 'noah', undefined, 'claude')).rejects.toBeInstanceOf(
				RoomBlockLocked
			);
		});

		it('un assistant tient les blocs qu’il vient de changer, puis les rend', async () => {
			const ana = await join('ana');
			await room.applyEdits([{ t: 'set', id: 'b', field: 'props', key: 'content', value: 'par Claude' }], 'noah', { clientId: 'claude', name: 'Claude', block: 'b' });
			expect(holdsOf(ana, 'claude')).toEqual(['b']);
			await room.receive(ana, presence('b'));
			await room.receive(ana, edit(1, 'b', 'par Ana'));
			expect(ana.of('locked')).toEqual([{ type: 'locked', seq: 1, block: 'b', by: 'Claude' }]);
			await clock.advance(GUEST_MS);
			expect(holdsOf(ana, 'ana-tab')).toEqual(['b']);
		});
	});
});

describe('parseServerEdits', () => {
	it('accepte des opérations de blocs et refuse les champs de la page', () => {
		expect(parseServerEdits([{ t: 'remove', id: 'a' }])).toHaveLength(1);
		expect(parseServerEdits([{ t: 'page', field: 'title', value: 'Autre' }])).toBeNull();
		expect(parseServerEdits([{ t: 'set', id: 'a', field: 'styles', key: 'color', value: { r: 1 } }])).toBeNull();
		expect(parseServerEdits([])).toBeNull();
	});
});

describe('parseClientMessage', () => {
	it('accepte les opérations bien formées', () => {
		const message = parseClientMessage(
			JSON.stringify({
				type: 'edits',
				seq: 4,
				edits: [
					{ t: 'insert', parent: null, index: 0, block: { id: 'n', component: 'Text', props: {}, styles: {}, children: [] } },
					{ t: 'set', id: 'n', field: 'styles', key: 'color', value: '#111' },
					{ t: 'set', id: 'n', field: 'props', key: 'content' },
					{ t: 'page', field: 'is_homepage', value: false }
				]
			})
		);
		expect(message?.type).toBe('edits');
	});

	it.each([
		['type inconnu', { type: 'publish' }],
		['aucune opération', { type: 'edits', seq: 1, edits: [] }],
		['bloc sans identifiant', { type: 'edits', seq: 1, edits: [{ t: 'insert', parent: null, index: 0, block: { component: 'Text', props: {}, styles: {} } }] }],
		['titre qui n’est pas un texte', { type: 'edits', seq: 1, edits: [{ t: 'page', field: 'title', value: { html: '<b>' } }] }],
		['champ de page inconnu', { type: 'edits', seq: 1, edits: [{ t: 'page', field: 'status', value: 'published' }] }],
		['composant vide', { type: 'edits', seq: 1, edits: [{ t: 'set', id: 'a', field: 'component', value: '' }] }],
		['style qui n’est pas une valeur CSS', { type: 'edits', seq: 1, edits: [{ t: 'set', id: 'a', field: 'styles', key: 'color', value: { a: 1 } }] }]
	])('refuse : %s', (_label, payload) => {
		expect(parseClientMessage(JSON.stringify(payload))).toBeNull();
	});
});
