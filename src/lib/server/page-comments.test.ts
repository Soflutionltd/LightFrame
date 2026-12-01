/**
 * Commentaires de page, sur un vrai SQLite portant la migration.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { memoryD1 } from '../../test/memory-d1';
import type { D1Like } from '#lib/db/d1-adapter.js';
import {
	CommentRefused,
	MAX_COMMENT_LENGTH,
	MAX_COMMENTS_PER_PAGE,
	addComment,
	countOpenThreads,
	deleteThread,
	listThreads,
	setThreadResolved
} from './page-comments.js';

describe('commentaires de page', () => {
	let db: D1Like;

	const write = (body: string, extra: { threadId?: string; blockId?: string; pageId?: string; kind?: 'member' | 'assistant' } = {}) =>
		addComment(db, {
			siteId: 'site-1',
			pageId: extra.pageId ?? 'page-1',
			blockId: extra.blockId,
			threadId: extra.threadId,
			body,
			authorId: 'ana',
			authorName: extra.kind === 'assistant' ? 'Assistant' : 'Ana',
			authorKind: extra.kind ?? 'member'
		});

	const refusal = async (attempt: Promise<unknown>) => {
		const err = await attempt.then(
			() => null,
			(caught: unknown) => caught
		);
		return err instanceof CommentRefused ? err.reason : err;
	};

	beforeEach(() => {
		db = memoryD1(['0038_page_comments.sql']);
	});

	it('range les réponses sous leur fil, de la plus ancienne à la plus récente', async () => {
		const thread = await write('Le titre est trop long', { blockId: 'b1' });
		await write('Raccourci à six mots', { threadId: thread.threadId, kind: 'assistant' });
		await write('Parfait', { threadId: thread.threadId });

		const [only] = await listThreads(db, 'page-1');
		expect(only.blockId).toBe('b1');
		expect(only.body).toBe('Le titre est trop long');
		expect(only.replies.map((reply) => reply.body)).toEqual(['Raccourci à six mots', 'Parfait']);
		expect(only.replies[0].authorKind).toBe('assistant');
	});

	it('ne mélange pas les pages', async () => {
		await write('Ici');
		await write('Ailleurs', { pageId: 'page-2' });
		expect((await listThreads(db, 'page-1')).map((thread) => thread.body)).toEqual(['Ici']);
	});

	it('montre les fils ouverts avant les fils réglés', async () => {
		const first = await write('Premier');
		await write('Second');
		expect(await setThreadResolved(db, 'page-1', first.threadId, true, 'ana')).toBe(true);
		const threads = await listThreads(db, 'page-1');
		expect(threads.map((thread) => thread.body)).toEqual(['Second', 'Premier']);
		expect(await countOpenThreads(db, 'page-1')).toBe(1);
	});

	it('ne règle pas deux fois, ni le fil d’une autre page, ni une réponse', async () => {
		const thread = await write('À revoir');
		const reply = await write('Vu', { threadId: thread.threadId });
		expect(await setThreadResolved(db, 'page-2', thread.threadId, true, 'ana')).toBe(false);
		expect(await setThreadResolved(db, 'page-1', reply.id, true, 'ana')).toBe(false);
		expect(await setThreadResolved(db, 'page-1', thread.threadId, true, 'ana')).toBe(true);
		expect(await setThreadResolved(db, 'page-1', thread.threadId, true, 'ana')).toBe(false);
		expect(await setThreadResolved(db, 'page-1', thread.threadId, false, 'ana')).toBe(true);
	});

	it('rouvre un fil réglé quand quelqu’un y répond', async () => {
		const thread = await write('À revoir');
		await setThreadResolved(db, 'page-1', thread.threadId, true, 'ana');
		await write('Finalement non', { threadId: thread.threadId });
		expect((await listThreads(db, 'page-1'))[0].resolvedAt).toBeNull();
	});

	it('refuse un texte vide ou trop long, et une réponse à un fil inconnu ou d’une autre page', async () => {
		expect(await refusal(write('   '))).toBe('empty');
		expect(await refusal(write('x'.repeat(MAX_COMMENT_LENGTH + 1)))).toBe('too_long');
		expect(await refusal(write('Réponse', { threadId: 'inconnu' }))).toBe('unknown_thread');
		const elsewhere = await write('Ailleurs', { pageId: 'page-2' });
		expect(await refusal(write('Réponse', { threadId: elsewhere.threadId }))).toBe('unknown_thread');
		const thread = await write('Fil');
		const reply = await write('Réponse', { threadId: thread.threadId });
		expect(await refusal(write('Réponse à une réponse', { threadId: reply.id }))).toBe('unknown_thread');
	});

	it('refuse au-delà du plafond de la page', async () => {
		for (let index = 0; index < MAX_COMMENTS_PER_PAGE; index++) await write(`Remarque ${index}`);
		expect(await refusal(write('Une de trop'))).toBe('page_full');
	});

	it('efface un fil avec ses réponses, et rien d’autre', async () => {
		const thread = await write('À effacer');
		await write('Réponse', { threadId: thread.threadId });
		await write('À garder');
		expect(await deleteThread(db, 'page-2', thread.threadId)).toBe(false);
		expect(await deleteThread(db, 'page-1', thread.threadId)).toBe(true);
		const left = await listThreads(db, 'page-1');
		expect(left.map((item) => item.body)).toEqual(['À garder']);
		const { results } = await db.prepare('SELECT COUNT(*) AS n FROM page_comments').bind().all<{ n: number }>();
		expect(Number(results?.[0]?.n)).toBe(1);
	});
});
