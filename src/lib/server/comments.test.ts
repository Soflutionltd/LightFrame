import { readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { memoryD1 } from '../../test/memory-d1';
import { threadComments, validateComment } from '#lib/utils/comments.js';
import {
	approvedComments,
	commentablePost,
	countByStatus,
	createComment,
	deleteForever,
	ipHash,
	isRateLimited,
	listForModeration,
	replyAsStaff,
	setStatus
} from './comments';

const SETTINGS = { language: 'fr', timezone: 'Europe/Paris', dateStyle: 'long' } as const;

function seed() {
	const db = memoryD1(readdirSync('migrations').filter((file) => file.endsWith('.sql')).sort());
	const post = db.raw.prepare(`INSERT INTO posts (id, site_id, title, slug, status, published_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)`);
	post.run('p1', 's1', 'Vernissage', 'vernissage', 'published', '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z');
	post.run('p2', 's1', 'Brouillon', 'brouillon', 'draft', null, '2026-01-01T00:00:00.000Z');
	post.run('p3', 's1', 'Demain', 'demain', 'published', '2099-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z');
	post.run('p4', 's2', 'Autre site', 'autre', 'published', '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z');
	return db;
}

const visitor = (content: string, extra: Partial<Parameters<typeof createComment>[1]> = {}) => ({
	name: 'Marie',
	email: 'marie@example.com',
	content,
	siteId: 's1',
	postId: 'p1',
	parentId: null,
	botCheck: 'passed' as const,
	lang: 'fr',
	ipHash: 'h1',
	...extra
});

describe('validation d’un commentaire', () => {
	it('nettoie les champs et refuse les saisies invalides, dans la langue de la page', () => {
		const ok = validateComment({ name: '  Marie   Curie ', email: 'Marie@Example.COM', content: '  Bravo\u0007 !\n\n\n\nSuperbe.  ' }, 'fr');
		expect(ok).toMatchObject({ ok: true, values: { name: 'Marie Curie', email: 'marie@example.com', content: 'Bravo !\n\nSuperbe.' } });
		const bad = validateComment({ name: 'M', email: 'pas-une-adresse', content: ' ' }, 'en');
		expect(bad.ok).toBe(false);
		expect(bad.errors).toEqual({ name: 'Please enter your name.', email: 'Invalid email address.', content: 'Your comment is empty.' });
		expect(validateComment({ name: 'Marie', email: 'm@e.fr', content: 'x'.repeat(5001) }).errors.content).toContain('5000');
	});

	it('range les réponses sous leur commentaire', () => {
		const at = (n: number) => `2026-01-0${n}T00:00:00.000Z`;
		const base = { name: 'A', staff: false, content: 'c', dateLabel: '' };
		const threads = threadComments([
			{ ...base, id: 'b', parentId: null, dateIso: at(2) },
			{ ...base, id: 'a', parentId: null, dateIso: at(1) },
			{ ...base, id: 'r', parentId: 'a', dateIso: at(3) },
			{ ...base, id: 'o', parentId: 'absent', dateIso: at(4) }
		]);
		expect(threads.map((thread) => thread.id)).toEqual(['a', 'b', 'o']);
		expect(threads[0].replies.map((reply) => reply.id)).toEqual(['r']);
	});
});

describe('commentaires en base', () => {
	it('n’accepte que les articles en ligne du site', async () => {
		const db = seed();
		expect(await commentablePost(db, 's1', 'p1')).toMatchObject({ title: 'Vernissage' });
		expect(await commentablePost(db, 's1', 'p2')).toBeNull();
		expect(await commentablePost(db, 's1', 'p3')).toBeNull();
		expect(await commentablePost(db, 's1', 'p4')).toBeNull();
	});

	it('garde un commentaire en attente, sans doublon, et n’affiche que les approuvés', async () => {
		const db = seed();
		const first = await createComment(db, visitor('Superbe exposition.'));
		expect(first.created).toBe(true);
		expect(await createComment(db, visitor('Superbe exposition.'))).toEqual({ created: false, reason: 'duplicate' });
		expect(await approvedComments(db, 'p1', SETTINGS)).toEqual([]);
		if (first.created) await setStatus(db, 's1', [first.id], 'approved');
		const shown = await approvedComments(db, 'p1', SETTINGS);
		expect(shown).toHaveLength(1);
		expect(shown[0]).toMatchObject({ name: 'Marie', content: 'Superbe exposition.', staff: false });
		expect(JSON.stringify(shown)).not.toContain('marie@example.com');
	});

	it('limite les envois d’une même adresse', async () => {
		const db = seed();
		for (let index = 0; index < 5; index += 1) await createComment(db, visitor(`Message ${index}`));
		expect(await isRateLimited(db, 'h1')).toBe(true);
		expect(await isRateLimited(db, 'h2')).toBe(false);
		expect(await ipHash('203.0.113.1', 's1', 'secret')).not.toBe(await ipHash('203.0.113.1', 's2', 'secret'));
	});

	it('rattache une réponse au premier niveau d’un commentaire approuvé du même article', async () => {
		const db = seed();
		const parent = await createComment(db, visitor('Question ?'));
		if (!parent.created) throw new Error('attendu');
		const orphan = await createComment(db, visitor('Réponse à un commentaire en attente', { parentId: parent.id, ipHash: 'h2' }));
		await setStatus(db, 's1', [parent.id], 'approved');
		const reply = await createComment(db, visitor('Réponse', { parentId: parent.id, ipHash: 'h3' }));
		const rows = db.raw.prepare('SELECT id, parent_id FROM comments').all() as Array<{ id: string; parent_id: string | null }>;
		const parentOf = (result: typeof reply) => (result.created ? rows.find((row) => row.id === result.id)?.parent_id : undefined);
		expect(parentOf(orphan)).toBeNull();
		expect(parentOf(reply)).toBe(parent.id);
	});

	it('une réponse de l’équipe est approuvée, approuve le commentaire visé et reste dans son site', async () => {
		const db = seed();
		const asked = await createComment(db, visitor('Horaires ?'));
		if (!asked.created) throw new Error('attendu');
		expect(await replyAsStaff(db, 's2', asked.id, { id: 'u1', name: 'Ana' }, 'Intrus')).toBeNull();
		expect(await replyAsStaff(db, 's1', asked.id, { id: 'u1', name: 'Ana' }, 'De 10 h à 18 h.')).not.toBeNull();
		const threads = threadComments(await approvedComments(db, 'p1', SETTINGS));
		expect(threads).toHaveLength(1);
		expect(threads[0].replies[0]).toMatchObject({ name: 'Ana', staff: true, content: 'De 10 h à 18 h.' });
	});

	it('modère par statut et ne supprime définitivement que depuis la corbeille ou les indésirables', async () => {
		const db = seed();
		const one = await createComment(db, visitor('Un'));
		const two = await createComment(db, visitor('Deux', { ipHash: 'h2' }));
		if (!one.created || !two.created) throw new Error('attendu');
		await setStatus(db, 's2', [one.id], 'spam');
		expect((await countByStatus(db, 's1')).pending).toBe(2);
		await setStatus(db, 's1', [one.id], 'spam');
		expect(await countByStatus(db, 's1')).toEqual({ pending: 1, approved: 0, spam: 1, trash: 0 });
		expect((await listForModeration(db, 's1', 'spam', 1))[0]).toMatchObject({ id: one.id, postTitle: 'Vernissage', email: 'marie@example.com' });
		await deleteForever(db, 's1', [one.id, two.id]);
		expect(await countByStatus(db, 's1')).toEqual({ pending: 1, approved: 0, spam: 0, trash: 0 });
	});
});
