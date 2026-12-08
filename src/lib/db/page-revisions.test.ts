/**
 * Révision du brouillon, versions enregistrées et auteurs, sur un vrai SQLite
 * portant les migrations.
 */

import { beforeEach, describe, expect, it } from 'vitest';
import { memoryD1 } from '../../test/memory-d1';
import { createD1DatabaseAdapter } from './d1-adapter';
import { RevisionConflictError } from './types';
import { assistantEditorId, editorNamesFrom, parseAssistantEditorId } from '#lib/server/cms/editors.js';
import type { PageContent } from '#lib/types/page.js';

const MIGRATIONS = ['0000_auth.sql', '0001_init.sql', '0003_page_publish_model.sql', '0012_seo.sql', '0021_page_revisions.sql', '0025_scheduled_publish.sql', '0034_page_changes.sql', '0038_page_comments.sql', '0049_page_parent.sql'];

function text(value: string): PageContent {
	return { blocks: [{ id: 'b1', component: 'Text', props: { content: value }, styles: {} }] };
}

describe('révision du brouillon', () => {
	let db: ReturnType<typeof createD1DatabaseAdapter>;
	let pageId: string;

	beforeEach(async () => {
		db = createD1DatabaseAdapter(memoryD1(MIGRATIONS));
		const page = await db.createPage({ site_id: 'site-1', title: 'À propos', slug: 'a-propos', content: text('départ') });
		pageId = page.id;
	});

	it('ne publie que le brouillon de la révision attendue', async () => {
		const read = await db.getPage(pageId);
		await db.updatePage(pageId, { content: text('écrit entre-temps') });
		await expect(db.publishPage(pageId, { expectedRevision: read?.revision })).rejects.toBeInstanceOf(RevisionConflictError);
		expect((await db.getPage(pageId))?.status).toBe('draft');
		const current = await db.getPage(pageId);
		const published = await db.publishPage(pageId, { expectedRevision: current?.revision });
		expect(published.status).toBe('published');
		expect(published.published_content).toEqual(text('écrit entre-temps'));
	});

	it('augmente à chaque écriture du brouillon', async () => {
		expect((await db.getPage(pageId))?.revision).toBe(0);
		const first = await db.updatePage(pageId, { content: text('un') });
		const second = await db.updatePage(pageId, { title: 'Titre' }, { expectedRevision: first.revision });
		expect([first.revision, second.revision]).toEqual([1, 2]);
	});

	it('refuse une écriture partie d’une révision périmée et rend le brouillon courant', async () => {
		await db.updatePage(pageId, { content: text('Ana') }, { expectedRevision: 0, editorId: 'ana' });
		const stale = db.updatePage(pageId, { content: text('Noah') }, { expectedRevision: 0, editorId: 'noah' });
		await expect(stale).rejects.toBeInstanceOf(RevisionConflictError);
		const conflict = (await stale.catch((err: unknown) => err)) as RevisionConflictError;
		expect(conflict.current.revision).toBe(1);
		expect(conflict.current.content).toEqual(text('Ana'));
		expect((await db.getPage(pageId))?.content).toEqual(text('Ana'));
	});

	it('ne laisse passer qu’une seule de deux écritures simultanées', async () => {
		const results = await Promise.allSettled([
			db.updatePage(pageId, { content: text('Ana') }, { expectedRevision: 0 }),
			db.updatePage(pageId, { content: text('Noah') }, { expectedRevision: 0 })
		]);
		expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
		expect((await db.getPage(pageId))?.revision).toBe(1);
	});
});

describe('versions et auteurs', () => {
	let db: ReturnType<typeof createD1DatabaseAdapter>;
	let pageId: string;

	beforeEach(async () => {
		db = createD1DatabaseAdapter(memoryD1(MIGRATIONS));
		const page = await db.createPage({ site_id: 'site-1', title: 'À propos', slug: 'a-propos', content: text('départ') });
		pageId = page.id;
	});

	it('garde l’état de départ au premier changement, puis nomme tous les auteurs de la version enregistrée', async () => {
		await db.updatePage(pageId, { content: text('un') }, { editorId: 'ana' });
		await db.updatePage(pageId, { content: text('deux') }, { editorId: 'noah' });
		await db.updatePage(pageId, { content: text('trois') }, { editorId: 'ana' });
		const saved = await db.savePageVersion(pageId, { createdBy: 'matt', kind: 'save' });

		expect(saved?.edited_by).toEqual(['ana', 'noah', 'matt']);
		const versions = await db.listPageVersions(pageId);
		expect(versions.map((version) => version.kind).sort()).toEqual(['initial', 'save']);
		expect(versions.find((version) => version.kind === 'initial')?.content).toEqual(text('départ'));
		expect(versions.find((version) => version.kind === 'save')?.content).toEqual(text('trois'));
	});

	it('ne regarde pas l’état de départ comme nouveau quand une version plus ancienne l’a déjà', async () => {
		await db.updatePage(pageId, { content: text('un') }, { editorId: 'ana' });
		await db.savePageVersion(pageId, { createdBy: 'ana', kind: 'save' });
		await db.savePageVersion(pageId, { createdBy: 'noah', kind: 'recovery', content: text('perdu') });
		await db.updatePage(pageId, { content: text('deux') }, { editorId: 'ana' });
		const kinds = (await db.listPageVersions(pageId)).map((version) => version.kind);
		expect(kinds.filter((kind) => kind === 'initial')).toHaveLength(1);
	});

	it('n’enregistre pas deux fois le même contenu', async () => {
		await db.updatePage(pageId, { content: text('un') }, { editorId: 'ana' });
		expect(await db.savePageVersion(pageId, { createdBy: 'ana', kind: 'save' })).not.toBeNull();
		expect(await db.savePageVersion(pageId, { createdBy: 'ana', kind: 'save' })).toBeNull();
	});

	it('repart d’une liste d’auteurs vide après un enregistrement', async () => {
		await db.updatePage(pageId, { content: text('un') }, { editorId: 'ana' });
		await db.savePageVersion(pageId, { createdBy: 'ana', kind: 'save' });
		await db.updatePage(pageId, { content: text('deux') }, { editorId: 'noah' });
		const second = await db.savePageVersion(pageId, { createdBy: 'noah', kind: 'save' });
		expect(second?.edited_by).toEqual(['noah']);
	});

	it('nomme à la publication tous ceux qui ont modifié la page depuis la précédente', async () => {
		await db.updatePage(pageId, { content: text('un') }, { editorId: 'ana' });
		await db.publishPage(pageId, { createdBy: 'ana' });
		expect((await db.getPageEditorIds(pageId)).unpublished).toEqual([]);

		await db.updatePage(pageId, { content: text('deux') }, { editorId: 'noah' });
		await db.updatePage(pageId, { title: 'Nouveau titre' }, { editorId: 'matt' });
		expect((await db.getPageEditorIds(pageId)).unpublished).toEqual(['noah', 'matt']);

		await db.publishPage(pageId, { createdBy: 'matt' });
		const published = (await db.listPageVersions(pageId)).find((version) => version.kind === 'publish');
		// L'ancien contenu en ligne garde les auteurs qui l'avaient écrit.
		expect(published?.content).toEqual(text('un'));
		expect(published?.edited_by).toEqual(['ana']);
	});

	it('garde une version de récupération au seul nom de son auteur, sans vider les auteurs du brouillon', async () => {
		await db.updatePage(pageId, { content: text('un') }, { editorId: 'ana' });
		const recovery = await db.savePageVersion(pageId, { createdBy: 'noah', kind: 'recovery', content: text('perdu') });
		expect(recovery?.edited_by).toEqual(['noah']);
		expect((await db.getPageEditorIds(pageId)).draft).toEqual(['ana']);
	});

	it('augmente la révision quand une version est reprise dans le brouillon', async () => {
		await db.updatePage(pageId, { content: text('un') }, { editorId: 'ana' });
		await db.savePageVersion(pageId, { createdBy: 'ana', kind: 'save' });
		await db.updatePage(pageId, { content: text('deux') }, { editorId: 'ana' });
		const before = (await db.getPage(pageId))!.revision!;
		const version = (await db.listPageVersions(pageId)).find((entry) => entry.kind === 'save')!;
		const reverted = await db.revertPage(pageId, version.id, { editorId: 'noah' });
		expect(reverted.content).toEqual(text('un'));
		expect(reverted.revision).toBe(before + 1);
	});
});

describe('noms des auteurs', () => {
	it('rend le nom, sinon l’adresse, et ignore un compte supprimé', async () => {
		const auth = memoryD1(MIGRATIONS);
		const insert = 'INSERT INTO user (id, name, email, emailVerified, createdAt, updatedAt) VALUES (?, ?, ?, 1, ?, ?)';
		const now = new Date().toISOString();
		await auth.prepare(insert).bind('ana', 'Ana Martin', 'ana@example.com', now, now).run();
		await auth.prepare(insert).bind('noah', '  ', 'noah@example.com', now, now).run();

		const names = await editorNamesFrom(auth, ['ana', 'noah', 'parti', 'ana']);
		expect([...names.values()]).toEqual([
			{ id: 'ana', name: 'Ana Martin' },
			{ id: 'noah', name: 'noah@example.com' }
		]);
	});

	it('nomme l’assistant qui a écrit et le compte pour lequel il agit', async () => {
		const auth = memoryD1([...MIGRATIONS, '0031_oauth_mcp.sql']);
		const now = new Date().toISOString();
		await auth
			.prepare('INSERT INTO user (id, name, email, emailVerified, createdAt, updatedAt) VALUES (?, ?, ?, 1, ?, ?)')
			.bind('ana', 'Ana Martin', 'ana@example.com', now, now)
			.run();
		await auth
			.prepare('INSERT INTO oauthClient (id, clientId, name, redirectUris) VALUES (?, ?, ?, ?)')
			.bind('c1', 'https://assistant.example/client.json', 'Claude', '[]')
			.run();

		const known = assistantEditorId('ana', 'https://assistant.example/client.json');
		const unnamed = assistantEditorId('ana', 'inconnu');
		const orphan = assistantEditorId('parti', 'https://assistant.example/client.json');
		expect(parseAssistantEditorId(known)).toEqual({ userId: 'ana', clientId: 'https://assistant.example/client.json' });
		expect(parseAssistantEditorId('ana')).toBeNull();
		expect(parseAssistantEditorId('assistant:sans-client')).toBeNull();

		const names = await editorNamesFrom(auth, [known, 'ana', unnamed, orphan]);
		expect(names.get(known)).toEqual({ id: known, name: 'Claude, assistant IA de Ana Martin', assistant: true });
		expect(names.get('ana')).toEqual({ id: 'ana', name: 'Ana Martin' });
		expect(names.get(unnamed)).toEqual({ id: unnamed, name: 'Un assistant, assistant IA de Ana Martin', assistant: true });
		expect(names.get(orphan)).toEqual({ id: orphan, name: 'Claude, assistant IA', assistant: true });
	});
});
