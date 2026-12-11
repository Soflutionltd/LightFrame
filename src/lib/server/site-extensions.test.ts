import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { RequestEvent } from '@sveltejs/kit';
import type { ExtensionId } from '#lib/extensions/index.js';

import type { SiteSettings } from '#lib/types/site.js';

const site = {
	id: 'site-a',
	user_id: 'alice',
	slug: 'a',
	extensions: [] as ExtensionId[],
	sidebar_hidden_extensions: [] as ExtensionId[],
	settings: {} as SiteSettings
};
const members = new Map<string, string>();
const updates: Record<string, unknown>[] = [];

vi.mock('#lib/db/server.js', () => ({
	hasD1: () => true,
	getServerDb: () => ({
		getSite: async (id: string) => (id === site.id ? site : null),
		updateSite: async (_id: string, data: Partial<typeof site>) => {
			updates.push(data);
			Object.assign(site, data);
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

const { deleteExtensionFromTrash, setSiteExtension, setSiteExtensionSidebar, trashedBuiltInExtensions } = await import(
	'./site-extensions'
);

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

beforeEach(() => {
	site.extensions = ['gallery', 'shop'];
	site.sidebar_hidden_extensions = [];
	site.settings = {};
	members.clear();
	updates.length = 0;
});

describe('réglage « Afficher dans la barre latérale » d’une extension', () => {
	it('le propriétaire masque puis réaffiche une extension active, qui reste active', async () => {
		expect(await setSiteExtensionSidebar(event('alice', { id: 'shop', shown: '0' }))).toEqual({ success: true });
		expect(site.sidebar_hidden_extensions).toEqual(['shop']);
		expect(site.extensions).toEqual(['gallery', 'shop']);

		expect(await setSiteExtensionSidebar(event('alice', { id: 'shop', shown: '1' }))).toEqual({ success: true });
		expect(site.sidebar_hidden_extensions).toEqual([]);
		expect(site.extensions).toEqual(['gallery', 'shop']);
	});

	it('masquer deux fois ne crée pas de doublon', async () => {
		await setSiteExtensionSidebar(event('alice', { id: 'shop', shown: '0' }));
		await setSiteExtensionSidebar(event('alice', { id: 'shop', shown: '0' }));
		expect(site.sidebar_hidden_extensions).toEqual(['shop']);
	});

	it('autorise un administrateur mais refuse éditeur, auteur, sans rôle et sans session', async () => {
		members.set('site-a:bob', 'admin');
		expect(await setSiteExtensionSidebar(event('bob', { id: 'shop', shown: '0' }))).toEqual({ success: true });
		updates.length = 0;

		for (const role of ['editor', 'author']) {
			members.set('site-a:bob', role);
			expect(await status(setSiteExtensionSidebar(event('bob', { id: 'shop', shown: '0' }))), role).toBe(403);
		}
		expect(await status(setSiteExtensionSidebar(event('mallory', { id: 'shop', shown: '0' })))).toBe(404);
		expect(await status(setSiteExtensionSidebar(event(null, { id: 'shop', shown: '0' })))).toBe(401);
		expect(updates).toEqual([]);
	});

	it('refuse une extension inconnue ou inactive et une valeur invalide, sans rien enregistrer', async () => {
		site.extensions = ['gallery'];
		const refused: Record<string, string>[] = [
			{ id: 'inconnue', shown: '0' },
			{ id: 'shop', shown: '0' },
			{ id: 'gallery', shown: 'oui' },
			{ id: 'gallery' },
			{ shown: '0' }
		];
		for (const fields of refused) {
			expect(await status(setSiteExtensionSidebar(event('alice', fields))), JSON.stringify(fields)).toBe(400);
		}
		expect(updates).toEqual([]);
	});
});

describe('activation d’une extension', () => {
	it('une extension désactivée va dans la corbeille puis réactivée revient affichée dans la barre latérale', async () => {
		site.sidebar_hidden_extensions = ['gallery', 'shop'];

		expect(await setSiteExtension(event('alice', { id: 'shop', enabled: '0' }))).toEqual({
			success: true,
			movedToTrashId: 'shop'
		});
		expect(site.extensions).toEqual(['gallery']);
		expect(site.sidebar_hidden_extensions).toEqual(['gallery']);
		expect(trashedBuiltInExtensions(site)).toEqual(['shop']);

		expect(await setSiteExtension(event('alice', { id: 'shop', enabled: '1' }))).toEqual({
			success: true,
			restoredId: 'shop'
		});
		expect(site.extensions).toEqual(['gallery', 'shop']);
		expect(site.sidebar_hidden_extensions).toEqual(['gallery']);
		expect(trashedBuiltInExtensions(site)).toEqual([]);
		expect(site.settings.extensionMetadata?.shop?.installedAt).toBeTruthy();
	});

	it('permet de supprimer définitivement une extension depuis la corbeille ou directement depuis l’état actif', async () => {
		await setSiteExtension(event('alice', { id: 'shop', enabled: '0' }));
		expect(trashedBuiltInExtensions(site)).toEqual(['shop']);

		expect(await status(deleteExtensionFromTrash(event('alice', { id: 'appstats' })))).toBe(400);
		expect(await deleteExtensionFromTrash(event('alice', { id: 'shop' }))).toEqual({
			success: true,
			deletedForeverId: 'shop'
		});
		expect(trashedBuiltInExtensions(site)).toEqual([]);
		expect(site.settings.trashedExtensions).toBeUndefined();

		// Suppression directe d'une extension encore active.
		expect(await deleteExtensionFromTrash(event('alice', { id: 'gallery' }))).toEqual({
			success: true,
			deletedForeverId: 'gallery'
		});
		expect(site.extensions).toEqual([]);
		expect(trashedBuiltInExtensions(site)).toEqual([]);
	});

	it('est réservée aux administrateurs et au propriétaire', async () => {
		members.set('site-a:bob', 'admin');
		expect(await setSiteExtension(event('bob', { id: 'shop', enabled: '0' }))).toEqual({
			success: true,
			movedToTrashId: 'shop'
		});
		updates.length = 0;

		for (const role of ['editor', 'author']) {
			members.set('site-a:bob', role);
			expect(await status(setSiteExtension(event('bob', { id: 'shop', enabled: '1' }))), role).toBe(403);
		}
		expect(await status(setSiteExtension(event('mallory', { id: 'shop', enabled: '0' })))).toBe(404);
		expect(await status(setSiteExtension(event(null, { id: 'shop', enabled: '0' })))).toBe(401);
		expect(updates).toEqual([]);
	});

	it('refuse une requête invalide', async () => {
		expect(await status(setSiteExtension(event('alice', { id: 'inconnue', enabled: '1' })))).toBe(400);
		expect(await status(setSiteExtension(event('alice', { id: 'shop', enabled: 'oui' })))).toBe(400);
		expect(updates).toEqual([]);
	});
});
