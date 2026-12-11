import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { RequestEvent } from '@sveltejs/kit';
import type { LinkedScreen } from '#lib/extensions/linked-screens.js';
import { LINKED_SCREENS_MAX } from '#lib/extensions/linked-screens.js';

const site = { id: 'site-a', user_id: 'alice', slug: 'a', linked_screens: [] as LinkedScreen[] };
const members = new Map<string, string>();
const updates: LinkedScreen[][] = [];

vi.mock('#lib/db/server.js', () => ({
	hasD1: () => true,
	getServerDb: () => ({
		getSite: async (id: string) => (id === site.id ? site : null),
		updateSite: async (_id: string, data: { linked_screens: LinkedScreen[] }) => {
			updates.push(data.linked_screens);
			site.linked_screens = data.linked_screens;
			return site;
		}
	}),
	getServerD1: () => ({
		prepare: () => ({
			bind: (siteId: string, userId: string) => ({
				first: async () => {
					const role = members.get(`${siteId}:${userId}`);
					return role ? { role } : null;
				}
			})
		})
	})
}));

const {
	addLinkedScreen,
	deleteLinkedScreenPermanently,
	removeLinkedScreen,
	restoreLinkedScreen,
	setLinkedScreenSidebar
} = await import('./linked-screens');

function event(userId: string | null, fields: Record<string, string>): RequestEvent<{ siteId: string }> {
	const body = new FormData();
	for (const [name, value] of Object.entries(fields)) body.set(name, value);
	return {
		request: new Request('https://site.example/admin/extensions', { method: 'POST', body }),
		params: { siteId: 'site-a' },
		locals: { user: userId ? { id: userId } : undefined }
	} as unknown as RequestEvent<{ siteId: string }>;
}

async function status(run: Promise<unknown>): Promise<number> {
	try {
		const result = (await run) as { status?: number };
		return result.status ?? 200;
	} catch (error) {
		return (error as { status?: number }).status ?? 500;
	}
}

const catalogue = { label: 'Catalogue', path: '/admin/catalogue', version: '1.0.0', installedAt: '2026-12-08T10:00:00.000Z' };

beforeEach(() => {
	site.linked_screens = [];
	members.clear();
	updates.length = 0;
});

describe('réglage des écrans reliés', () => {
	it('le propriétaire ajoute un écran avec version obligatoire et date d’installation automatique', async () => {
		expect(
			await addLinkedScreen(event('alice', { label: ' Catalogue ', path: ' /admin/catalogue ', version: ' 1.2.0 ' }))
		).toEqual({ success: true });
		expect(site.linked_screens).toHaveLength(1);
		expect(site.linked_screens[0]).toMatchObject({
			label: 'Catalogue',
			path: '/admin/catalogue',
			version: '1.2.0'
		});
		expect(site.linked_screens[0].installedAt).toBeTruthy();
	});

	it('le propriétaire retire un écran vers la corbeille, peut le restaurer puis le supprimer définitivement', async () => {
		site.linked_screens = [catalogue, { label: 'Stocks', path: '/admin/stocks', version: '1.0.0' }];
		expect(await removeLinkedScreen(event('alice', { path: '/admin/catalogue' }))).toEqual({
			success: true,
			movedToTrash: 'Catalogue'
		});
		expect(site.linked_screens).toHaveLength(2);
		expect(site.linked_screens[0].trashedAt).toBeTruthy();
		expect(site.linked_screens[1]).toEqual({ label: 'Stocks', path: '/admin/stocks', version: '1.0.0' });

		// Suppression définitive refusée si le chemin n'existe pas.
		expect(await status(deleteLinkedScreenPermanently(event('alice', { path: '/admin/inexistant' })))).toBe(400);

		// Restauration en un clic : conserve version et date d'installation.
		expect(await restoreLinkedScreen(event('alice', { path: '/admin/catalogue' }))).toEqual({
			success: true,
			restored: 'Catalogue'
		});
		expect(site.linked_screens).toEqual([catalogue, { label: 'Stocks', path: '/admin/stocks', version: '1.0.0' }]);

		// Suppression définitive possible depuis l'état désactivé ET directement depuis l'état actif.
		await removeLinkedScreen(event('alice', { path: '/admin/catalogue' }));
		expect(await deleteLinkedScreenPermanently(event('alice', { path: '/admin/catalogue' }))).toEqual({
			success: true,
			deletedForever: 'Catalogue'
		});
		expect(site.linked_screens).toEqual([{ label: 'Stocks', path: '/admin/stocks', version: '1.0.0' }]);

		expect(await deleteLinkedScreenPermanently(event('alice', { path: '/admin/stocks' }))).toEqual({
			success: true,
			deletedForever: 'Stocks'
		});
		expect(site.linked_screens).toEqual([]);
	});

	it('ré-ajouter un chemin présent dans la corbeille le restaure proprement', async () => {
		site.linked_screens = [{ ...catalogue, trashedAt: '2026-12-08T15:00:00.000Z' }];
		expect(
			await addLinkedScreen(event('alice', { label: 'Catalogue V2', path: '/admin/catalogue', version: '2.0.0' }))
		).toEqual({
			success: true
		});
		expect(site.linked_screens).toHaveLength(1);
		expect(site.linked_screens[0]).toMatchObject({
			label: 'Catalogue V2',
			path: '/admin/catalogue',
			version: '2.0.0'
		});
		expect(site.linked_screens[0].trashedAt).toBeUndefined();
		expect(site.linked_screens[0].installedAt).toBeTruthy();
	});

	it('autorise un administrateur mais refuse éditeur, auteur, sans rôle et sans session', async () => {
		site.linked_screens = [catalogue];
		members.set('site-a:bob', 'admin');
		expect(await addLinkedScreen(event('bob', { label: 'Stocks', path: '/admin/stocks', version: '1.0.0' }))).toEqual({
			success: true
		});
		expect(await removeLinkedScreen(event('bob', { path: '/admin/stocks' }))).toEqual({
			success: true,
			movedToTrash: 'Stocks'
		});
		updates.length = 0;

		for (const role of ['editor', 'author']) {
			members.set('site-a:bob', role);
			expect(await status(addLinkedScreen(event('bob', { label: 'CRM', path: '/admin/crm', version: '1.0.0' })))).toBe(
				403
			);
			expect(await status(removeLinkedScreen(event('bob', { path: '/admin/catalogue' })))).toBe(403);
		}
		expect(await status(addLinkedScreen(event('mallory', { label: 'CRM', path: '/admin/crm', version: '1.0.0' })))).toBe(
			404
		);
		expect(await status(removeLinkedScreen(event(null, { path: '/admin/catalogue' })))).toBe(401);
		expect(updates).toEqual([]);
	});

	it('refuse un écran invalide ou sans version SemVer, sans rien enregistrer', async () => {
		site.linked_screens = [catalogue];
		const refused: Record<string, string>[] = [
			{ label: '', path: '/admin/stocks', version: '1.0.0' },
			{ label: 'Ailleurs', path: 'https://autre.example/admin', version: '1.0.0' },
			{ label: 'Ailleurs', path: '//autre.example/admin', version: '1.0.0' },
			{ label: 'Doublon', path: '/admin/catalogue', version: '1.0.0' },
			{ label: 'Sans chemin', version: '1.0.0' },
			{ label: 'Sans version', path: '/admin/stocks' },
			{ label: 'Version invalide', path: '/admin/stocks', version: 'v1' }
		];
		for (const fields of refused) {
			const result = (await addLinkedScreen(event('alice', fields))) as { status?: number; data?: { linkedScreenError?: string } };
			expect(result.status, JSON.stringify(fields)).toBe(400);
			expect(result.data?.linkedScreenError).toBeTruthy();
		}
		expect(updates).toEqual([]);
	});

	it(`refuse un écran de plus que la limite de ${LINKED_SCREENS_MAX}`, async () => {
		site.linked_screens = Array.from({ length: LINKED_SCREENS_MAX }, (_, index) => ({
			label: `Écran ${index}`,
			path: `/admin/ecran-${index}`,
			version: '1.0.0'
		}));
		expect(
			await status(addLinkedScreen(event('alice', { label: 'Stocks', path: '/admin/stocks', version: '1.0.0' })))
		).toBe(400);
		expect(updates).toEqual([]);
	});

	it('refuse de retirer un écran absent de la liste', async () => {
		site.linked_screens = [catalogue];
		expect(await status(removeLinkedScreen(event('alice', { path: '/admin/absent' })))).toBe(400);
		expect(updates).toEqual([]);
	});

	it('rend l’erreur d’une action sur la liste sous sa propre clé, hors du formulaire d’ajout', async () => {
		site.linked_screens = [catalogue];
		type Failure = { status?: number; data?: { linkedListError?: string; linkedScreenError?: string } };
		const failures = [
			(await removeLinkedScreen(event('alice', { path: '/admin/absent' }))) as Failure,
			(await setLinkedScreenSidebar(event('alice', { path: '/admin/absent', shown: '0' }))) as Failure
		];
		for (const failure of failures) {
			expect(failure.status).toBe(400);
			expect(failure.data?.linkedListError).toBeTruthy();
			expect(failure.data?.linkedScreenError).toBeUndefined();
		}
	});
});

describe('réglage « Afficher dans la barre latérale » d’un écran relié', () => {
	const stocks = { label: 'Stocks', path: '/admin/stocks' };

	it('le propriétaire masque puis réaffiche un écran, sans toucher aux autres', async () => {
		site.linked_screens = [catalogue, stocks];
		expect(await setLinkedScreenSidebar(event('alice', { path: '/admin/catalogue', shown: '0' }))).toEqual({ success: true });
		expect(site.linked_screens).toEqual([{ ...catalogue, sidebar: false }, stocks]);

		expect(await setLinkedScreenSidebar(event('alice', { path: '/admin/catalogue', shown: '1' }))).toEqual({ success: true });
		expect(site.linked_screens).toEqual([catalogue, stocks]);
	});

	it('autorise un administrateur mais refuse éditeur, auteur, sans rôle et sans session', async () => {
		site.linked_screens = [catalogue];
		members.set('site-a:bob', 'admin');
		expect(await setLinkedScreenSidebar(event('bob', { path: '/admin/catalogue', shown: '0' }))).toEqual({ success: true });
		updates.length = 0;

		for (const role of ['editor', 'author']) {
			members.set('site-a:bob', role);
			expect(await status(setLinkedScreenSidebar(event('bob', { path: '/admin/catalogue', shown: '1' }))), role).toBe(403);
		}
		expect(await status(setLinkedScreenSidebar(event('mallory', { path: '/admin/catalogue', shown: '0' })))).toBe(404);
		expect(await status(setLinkedScreenSidebar(event(null, { path: '/admin/catalogue', shown: '0' })))).toBe(401);
		expect(updates).toEqual([]);
	});

	it('refuse un écran absent de la liste ou une valeur invalide, sans rien enregistrer', async () => {
		site.linked_screens = [catalogue];
		const refused: Record<string, string>[] = [
			{ path: '/admin/absent', shown: '0' },
			{ path: '/admin/catalogue', shown: 'oui' },
			{ path: '/admin/catalogue' },
			{ shown: '0' }
		];
		for (const fields of refused) {
			expect(await status(setLinkedScreenSidebar(event('alice', fields))), JSON.stringify(fields)).toBe(400);
		}
		expect(updates).toEqual([]);
	});

	it('un écran masqué garde son réglage quand on en ajoute ou retire un autre', async () => {
		site.linked_screens = [{ ...catalogue, sidebar: false }];
		await addLinkedScreen(event('alice', { ...stocks, version: '1.0.0' }));
		expect(site.linked_screens[0]).toEqual({ ...catalogue, sidebar: false });
		expect(site.linked_screens[1]).toMatchObject({ ...stocks, version: '1.0.0' });
		await removeLinkedScreen(event('alice', { path: '/admin/stocks' }));
		expect(site.linked_screens[0]).toEqual({ ...catalogue, sidebar: false });
		expect(site.linked_screens[1].trashedAt).toBeTruthy();
	});
});
