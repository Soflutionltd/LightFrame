import { readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { createD1DatabaseAdapter } from '#lib/db/d1-adapter.js';
import { memoryD1 } from '../../test/memory-d1';
import { getPublishedPost } from './blog';
import { PostConflictError, discardDraft, listPostVersions, publishDraft, restorePostVersion, saveDraft } from './post-drafts';

const SETTINGS = { language: 'fr', timezone: 'Europe/Paris', dateStyle: 'long' } as const;

async function seed() {
	const db = memoryD1(readdirSync('migrations').filter((file) => file.endsWith('.sql')).sort());
	const posts = createD1DatabaseAdapter(db);
	const post = await posts.createPost({ site_id: 's1', title: 'Vernissage', slug: 'vernissage', content: 'Texte en ligne', status: 'published' });
	return { db, posts, post };
}

describe('brouillon d’un article en ligne', () => {
	it('garde le site sur la version en ligne jusqu’à la mise à jour', async () => {
		const { db, posts, post } = await seed();
		const drafted = await saveDraft(db, post, { title: 'Vernissage de mars', content: 'Texte revu' }, post.revision);
		expect(drafted.draft).toEqual({ title: 'Vernissage de mars', content: 'Texte revu' });
		expect(drafted.title).toBe('Vernissage');
		expect((await getPublishedPost(db, 's1', 'vernissage', SETTINGS, false))?.title).toBe('Vernissage');
		expect((await getPublishedPost(db, 's1', 'vernissage', SETTINGS, true))?.title).toBe('Vernissage de mars');

		const live = await publishDraft(db, drafted, 'ana', drafted.revision);
		expect(live).toMatchObject({ title: 'Vernissage de mars', content: 'Texte revu', draft: null });
		expect((await getPublishedPost(db, 's1', 'vernissage', SETTINGS, false))?.title).toBe('Vernissage de mars');
		const versions = await listPostVersions(db, post.id);
		expect(versions).toMatchObject([{ kind: 'publish', createdBy: 'ana', title: 'Vernissage' }]);
		expect((await posts.getPost(post.id))?.revision).toBeGreaterThan(drafted.revision ?? 0);
	});

	it('refuse une écriture partie d’une révision périmée', async () => {
		const { db, posts, post } = await seed();
		await saveDraft(db, post, { title: 'Version A' }, post.revision);
		await expect(saveDraft(db, post, { title: 'Version B' }, post.revision)).rejects.toBeInstanceOf(PostConflictError);
		// Les routes relisent l'article en base : seule la révision envoyée par le navigateur est ancienne.
		const fresh = await posts.getPost(post.id);
		if (!fresh) throw new Error('attendu');
		await expect(publishDraft(db, fresh, 'ana', post.revision)).rejects.toBeInstanceOf(PostConflictError);
		await expect(discardDraft(db, fresh, post.revision)).rejects.toBeInstanceOf(PostConflictError);
	});

	it('efface un brouillon qui revient à la version en ligne, ou qu’on abandonne', async () => {
		const { db, post } = await seed();
		const back = await saveDraft(db, post, { title: 'Vernissage' });
		expect(back.draft).toBeNull();
		const drafted = await saveDraft(db, back, { title: 'Autre' });
		expect((await discardDraft(db, drafted, drafted.revision)).draft).toBeNull();
	});

	it('restaure une version dans le brouillon d’un article en ligne', async () => {
		const { db, post } = await seed();
		const live = await publishDraft(db, await saveDraft(db, post, { title: 'Nouveau titre' }), 'ana');
		const [version] = await listPostVersions(db, post.id);
		const restored = await restorePostVersion(db, live, version.id, 'ana');
		expect(restored).toMatchObject({ title: 'Nouveau titre', draft: { title: 'Vernissage' } });
		expect(await restorePostVersion(db, live, 'absente', 'ana')).toBeNull();
	});
});
