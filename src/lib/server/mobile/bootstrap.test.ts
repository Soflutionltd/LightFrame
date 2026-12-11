import { readFileSync } from 'node:fs';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import { describe, expect, it } from 'vitest';
import { createD1DatabaseAdapter, type D1Like } from '#lib/db/d1-adapter.js';
import { buildMobileBootstrap } from './bootstrap.js';

function memoryCmsDb(): D1Like {
	const raw = new DatabaseSync(':memory:');
	for (const file of [
		'migrations/0000_auth.sql',
		'migrations/0001_init.sql',
		'migrations/0009_site_members.sql',
		'migrations/0013_site_extensions.sql',
		'migrations/0017_site_settings.sql',
		'migrations/0044_linked_screens.sql',
		'migrations/0045_extension_sidebar.sql',
		'migrations/0056_builder_ai_chat.sql',
		'migrations/0057_collection_sidebar.sql',
		'migrations/0060_ai_provider_keys.sql'
	]) {
		raw.exec(readFileSync(file, 'utf8'));
	}
	return {
		prepare(query: string) {
			const statement = (values: unknown[]) => ({
				bind: (...next: unknown[]) => statement(next),
				first: async <T>() =>
					(raw.prepare(query).get(...(values as SQLInputValue[])) as T | undefined) ?? null,
				all: async <T>() => ({
					results: raw.prepare(query).all(...(values as SQLInputValue[])) as T[]
				}),
				run: async () => raw.prepare(query).run(...(values as SQLInputValue[]))
			});
			return statement([]);
		}
	} as unknown as D1Like;
}

describe('buildMobileBootstrap', () => {
	it('returns owner and member sites with roles, active extensions, and AI capabilities', async () => {
		const d1 = memoryCmsDb();
		const cmsDb = createD1DatabaseAdapter(d1);

		const ownedSite = await cmsDb.createSite({
			user_id: 'u1',
			name: 'Atelier Demo',
			slug: 'atelier-demo'
		});
		await cmsDb.updateSite(ownedSite.id, {
			extensions: ['gallery', 'shop'],
			is_published: true
		});

		const memberSite = await cmsDb.createSite({
			user_id: 'u2',
			name: 'Magazine Demo',
			slug: 'magazine-demo'
		});
		await d1
			.prepare("INSERT INTO site_members (site_id, user_id, role, created_at) VALUES (?, 'u1', 'author', '2026-12-09T00:00:00Z')")
			.bind(memberSite.id)
			.run();

		const payload = await buildMobileBootstrap({
			cmsDb,
			cmsD1: d1,
			user: {
				id: 'u1',
				email: 'alice@example.com',
				name: 'Alice',
				username: 'alice',
				displayUsername: 'Alice',
				twoFactorEnabled: true,
				locale: 'fr'
			},
			device: null,
			origin: 'https://atelier.example/',
			instanceVersion: '1.9.0',
			monoSite: false,
			envBindings: { OPENAI_API_KEY: 'sk-test' }
		});

		expect(payload.apiVersion).toBe(1);
		expect(payload.instance).toEqual({
			version: '1.9.0',
			mode: 'product',
			origin: 'https://atelier.example'
		});
		expect(payload.sites).toHaveLength(2);

		const owned = payload.sites.find((site) => site.id === ownedSite.id)!;
		expect(owned.role).toBe('owner');
		expect(owned.extensions.map((ext) => ext.id)).toEqual(['gallery', 'shop']);
		expect(owned.capabilities).toEqual({
			canEdit: true,
			canPublish: true,
			canManageSettings: true,
			canUseAi: true,
			aiConfigured: true
		});

		const member = payload.sites.find((site) => site.id === memberSite.id)!;
		expect(member.role).toBe('author');
		expect(member.capabilities.canEdit).toBe(true);
		expect(member.capabilities.canPublish).toBe(false);
		expect(member.capabilities.canManageSettings).toBe(false);
	});
});
