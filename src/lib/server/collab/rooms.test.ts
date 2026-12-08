import { afterEach, describe, expect, it, vi } from 'vitest';
import { env } from 'cloudflare:workers';

// Le contrôle d'accès et le chargement du site ouvrent la base : hors sujet ici, et absents hors SvelteKit.
vi.mock('#lib/server/site-access.js', () => ({ requirePageAccess: vi.fn(async () => ({ userId: 'ana' })), isSiteMember: vi.fn(async () => true) }));
vi.mock('#lib/server/site-loader.js', () => ({ isSiteInstance: () => false }));
vi.mock('#lib/db/server.js', () => ({ getServerDb: vi.fn() }));
vi.mock('#lib/server/preview.js', () => ({ PREVIEW_TOKEN_PARAM: 'lf-token', previewAccessUntil: vi.fn() }));

const { applyThroughRoom, hasPageRooms, isPageRoomPath, openPageRoom } = await import('./rooms');
const { getServerDb } = await import('#lib/db/server.js');
const { previewAccessUntil } = await import('#lib/server/preview.js');
const { ROOM_HEADERS } = await import('./room-headers');

const namespace = {
	idFromName: (name: string) => name,
	get: () => ({ fetch: async () => Response.json({ ok: true }) })
} as unknown as DurableObjectNamespace;

afterEach(() => {
	delete env.PAGE_ROOMS;
	delete env.PAGE_ROOMS_DISABLED;
});

describe('salles de pages', () => {
	it('n’existent pas sans liaison : l’appelant écrit en base lui-même', async () => {
		expect(hasPageRooms()).toBe(false);
		expect(await applyThroughRoom('page-1', { title: 'A' }, 'ana')).toBe(false);
	});

	it('servent les écritures quand la liaison est là', async () => {
		env.PAGE_ROOMS = namespace;
		expect(hasPageRooms()).toBe(true);
		expect(await applyThroughRoom('page-1', { title: 'A' }, 'ana')).toBe(true);
	});

	it('se coupent par PAGE_ROOMS_DISABLED sans retirer la liaison', async () => {
		env.PAGE_ROOMS = namespace;
		env.PAGE_ROOMS_DISABLED = '1';
		expect(hasPageRooms()).toBe(false);
		expect(await applyThroughRoom('page-1', { title: 'A' }, 'ana')).toBe(false);
	});

	it('ne reconnaît que l’adresse de salle d’une page', () => {
		expect(isPageRoomPath('/api/pages/abc/room')).toBe(true);
		expect(isPageRoomPath('/api/pages/abc/watch')).toBe(true);
		expect(isPageRoomPath('/api/pages/abc/room/extra')).toBe(false);
		expect(isPageRoomPath('/api/pages/a/b/room')).toBe(false);
		expect(isPageRoomPath('/blog/room')).toBe(false);
	});

	describe('connexion d’un aperçu', () => {
		/** En-têtes transmis à la salle par le serveur. */
		const sent: { headers: Headers | null } = { headers: null };
		/** Lu par une fonction : le compilateur ne suppose pas la valeur posée juste avant l'appel. */
		const headersSent = (): Headers | null => sent.headers;
		const recording = {
			idFromName: (name: string) => name,
			get: () => ({
				fetch: async (_url: string, init: { headers: Headers }) => {
					sent.headers = init.headers;
					return Response.json({ ok: true });
				}
			})
		} as unknown as DurableObjectNamespace;

		function upgrade(path: string, extra: Record<string, string> = {}) {
			const url = new URL(`https://site.test${path}`);
			return {
				url,
				request: new Request(url, { headers: { upgrade: 'websocket', origin: url.origin, ...extra } }),
				cookies: { get: () => undefined },
				locals: { user: { id: 'ana', twoFactorEnabled: true }, session: { expiresAt: new Date(Date.now() + 3_600_000) } }
			} as unknown as Parameters<typeof openPageRoom>[0];
		}

		function pageExists(exists: boolean) {
			vi.mocked(getServerDb).mockReturnValue({
				getPage: async () => (exists ? { id: 'page-1', site_id: 'site-a' } : null),
				getSite: async () => ({ id: 'site-a' })
			} as unknown as ReturnType<typeof getServerDb>);
		}

		it('répond pareil pour un aperçu refusé et pour une page inconnue', async () => {
			env.PAGE_ROOMS = recording;
			sent.headers = null;
			pageExists(true);
			vi.mocked(previewAccessUntil).mockResolvedValue(null);
			expect((await openPageRoom(upgrade('/api/pages/page-1/watch'))).status).toBe(404);
			pageExists(false);
			expect((await openPageRoom(upgrade('/api/pages/inconnue/watch'))).status).toBe(404);
			expect(headersSent()).toBeNull();
		});

		it('refuse une autre origine', async () => {
			env.PAGE_ROOMS = recording;
			pageExists(true);
			vi.mocked(previewAccessUntil).mockResolvedValue(Date.now() + 60_000);
			const response = await openPageRoom(upgrade('/api/pages/page-1/watch', { origin: 'https://ailleurs.test' }));
			expect(response.status).toBe(403);
		});

		it('entre en lecture seule, sans rien garder des en-têtes envoyés par le navigateur', async () => {
			env.PAGE_ROOMS = recording;
			sent.headers = null;
			pageExists(true);
			const until = Date.now() + 60_000;
			vi.mocked(previewAccessUntil).mockResolvedValue(until);
			await openPageRoom(
				upgrade('/api/pages/page-1/watch', {
					[ROOM_HEADERS.user]: 'ana',
					[ROOM_HEADERS.viewer]: '0',
					[ROOM_HEADERS.sessionExpiresAt]: '9999999999999',
					[ROOM_HEADERS.site]: 'other-site'
				})
			);
			expect(headersSent()?.get(ROOM_HEADERS.viewer)).toBe('1');
			expect(headersSent()?.get(ROOM_HEADERS.user)).toBe('viewer');
			expect(headersSent()?.get(ROOM_HEADERS.page)).toBe('page-1');
			expect(headersSent()?.get(ROOM_HEADERS.sessionExpiresAt)).toBe(String(until));
			expect(headersSent()?.has(ROOM_HEADERS.site)).toBe(false);
		});

		it('un éditeur n’est jamais pris pour un aperçu', async () => {
			env.PAGE_ROOMS = recording;
			sent.headers = null;
			await openPageRoom(upgrade('/api/pages/page-1/room?client=abcdefgh-1234', { [ROOM_HEADERS.viewer]: '1', [ROOM_HEADERS.site]: 'other-site' }));
			expect(headersSent()?.get(ROOM_HEADERS.user)).toBe('ana');
			expect(headersSent()?.has(ROOM_HEADERS.viewer)).toBe(false);
			// Un navigateur ne peut pas envoyer sa connexion vers la salle d'un site.
			expect(headersSent()?.has(ROOM_HEADERS.site)).toBe(false);
		});
	});
});
