/**
 * LIGHTFRAME — Historique des conversations du chat constructeur et suivi de consommation (D1).
 * Prend en compte les tokens lus/écrits en cache (migration 0066) et les fils de conversation
 * multiples (migration 0072) avec repli automatique si une base n'est pas encore migrée.
 */

import type { D1Like } from '#lib/db/d1-adapter.js';
import { estimateTokenCostUsd } from '#lib/ai/models.js';

export const LEGACY_THREAD_ID = 'legacy';

export interface PageChatThread {
	id: string;
	siteId: string;
	pageId: string;
	userId: string;
	title: string;
	messageCount: number;
	createdAt: string;
	updatedAt: string;
}

export interface PageChatMessage {
	id: string;
	siteId: string;
	pageId: string;
	threadId?: string | null;
	userId: string;
	role: 'user' | 'assistant';
	content: string;
	provider: string;
	model: string;
	inputTokens: number;
	outputTokens: number;
	cacheReadTokens?: number;
	cacheWriteTokens?: number;
	editsCount: number;
	createdAt: string;
}

export interface MonthlyAiUsage {
	calls: number;
	inputTokens: number;
	outputTokens: number;
	cacheReadTokens?: number;
	cacheWriteTokens?: number;
	estimatedCostUsd: number;
}

interface MessageRow {
	id: string;
	site_id: string;
	page_id: string;
	thread_id?: string | null;
	user_id: string;
	role: 'user' | 'assistant';
	content: string;
	provider: string;
	model: string;
	input_tokens: number;
	output_tokens: number;
	cache_read_tokens?: number | null;
	cache_write_tokens?: number | null;
	edits_count: number;
	created_at: string;
}

interface ThreadRow {
	id: string;
	site_id: string;
	page_id: string;
	user_id: string;
	title: string;
	message_count: number;
	created_at: string;
	updated_at: string;
}

function isMissingSchemaError(err: unknown): boolean {
	const msg = err instanceof Error ? err.message : String(err);
	return /no such (column|table)|has no column named/i.test(msg);
}

function mapRow(row: MessageRow): PageChatMessage {
	return {
		id: row.id,
		siteId: row.site_id,
		pageId: row.page_id,
		threadId: row.thread_id ?? null,
		userId: row.user_id,
		role: row.role,
		content: row.content,
		provider: row.provider,
		model: row.model,
		inputTokens: Number(row.input_tokens ?? 0),
		outputTokens: Number(row.output_tokens ?? 0),
		cacheReadTokens: Number(row.cache_read_tokens ?? 0),
		cacheWriteTokens: Number(row.cache_write_tokens ?? 0),
		editsCount: Number(row.edits_count ?? 0),
		createdAt: row.created_at
	};
}

export function buildThreadTitle(rawMessage: string): string {
	const cleaned = rawMessage.replace(/\s+/g, ' ').trim();
	if (!cleaned) return '';
	return cleaned.length > 64 ? `${cleaned.slice(0, 61).trimEnd()}…` : cleaned;
}

export async function listPageChatThreads(
	db: D1Like,
	siteId: string,
	pageId: string,
	limit = 30
): Promise<PageChatThread[]> {
	const safeLimit = Math.max(1, Math.min(limit, 50));
	const threads: PageChatThread[] = [];

	try {
		const { results } = await db
			.prepare(
				`SELECT t.id, t.site_id, t.page_id, t.user_id, t.title, t.created_at, t.updated_at,
				        COUNT(m.id) AS message_count
				 FROM page_chat_threads t
				 LEFT JOIN page_chat_messages m
				   ON m.site_id = t.site_id AND m.page_id = t.page_id AND m.thread_id = t.id
				 WHERE t.site_id = ?1 AND t.page_id = ?2
				 GROUP BY t.id
				 ORDER BY t.updated_at DESC
				 LIMIT ?3`
			)
			.bind(siteId, pageId, safeLimit)
			.all<ThreadRow>();

		for (const row of results ?? []) {
			threads.push({
				id: row.id,
				siteId: row.site_id,
				pageId: row.page_id,
				userId: row.user_id,
				title: row.title,
				messageCount: Number(row.message_count ?? 0),
				createdAt: row.created_at,
				updatedAt: row.updated_at
			});
		}

		// Preserve any pre-migration messages (thread_id IS NULL) as a read/continueable legacy thread.
		const legacySummary = await db
			.prepare(
				`SELECT COUNT(*) AS message_count,
				        MIN(created_at) AS created_at,
				        MAX(created_at) AS updated_at,
				        (SELECT content FROM page_chat_messages
				         WHERE site_id = ?1 AND page_id = ?2 AND thread_id IS NULL AND role = 'user'
				         ORDER BY created_at ASC LIMIT 1) AS first_prompt
				 FROM page_chat_messages
				 WHERE site_id = ?1 AND page_id = ?2 AND thread_id IS NULL`
			)
			.bind(siteId, pageId)
			.first<{
				message_count: number;
				created_at: string | null;
				updated_at: string | null;
				first_prompt: string | null;
			}>();

		if (legacySummary && Number(legacySummary.message_count ?? 0) > 0) {
			threads.push({
				id: LEGACY_THREAD_ID,
				siteId,
				pageId,
				userId: '',
				title: buildThreadTitle(legacySummary.first_prompt ?? ''),
				messageCount: Number(legacySummary.message_count ?? 0),
				createdAt: legacySummary.created_at ?? new Date().toISOString(),
				updatedAt: legacySummary.updated_at ?? new Date().toISOString()
			});
		}
	} catch (err) {
		if (!isMissingSchemaError(err)) throw err;
		// Base non migrée : expose un fil unique si des messages existent.
		const summary = await db
			.prepare(
				`SELECT COUNT(*) AS message_count,
				        MIN(created_at) AS created_at,
				        MAX(created_at) AS updated_at,
				        (SELECT content FROM page_chat_messages
				         WHERE site_id = ?1 AND page_id = ?2 AND role = 'user'
				         ORDER BY created_at ASC LIMIT 1) AS first_prompt
				 FROM page_chat_messages
				 WHERE site_id = ?1 AND page_id = ?2`
			)
			.bind(siteId, pageId)
			.first<{
				message_count: number;
				created_at: string | null;
				updated_at: string | null;
				first_prompt: string | null;
			}>();

		if (summary && Number(summary.message_count ?? 0) > 0) {
			threads.push({
				id: LEGACY_THREAD_ID,
				siteId,
				pageId,
				userId: '',
				title: buildThreadTitle(summary.first_prompt ?? ''),
				messageCount: Number(summary.message_count ?? 0),
				createdAt: summary.created_at ?? new Date().toISOString(),
				updatedAt: summary.updated_at ?? new Date().toISOString()
			});
		}
	}

	return threads.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export async function createPageChatThread(
	db: D1Like,
	entry: {
		id?: string;
		siteId: string;
		pageId: string;
		userId: string;
		title: string;
		createdAt?: string;
	}
): Promise<PageChatThread | null> {
	const id = entry.id ?? crypto.randomUUID();
	const now = entry.createdAt ?? new Date().toISOString();
	const title = buildThreadTitle(entry.title);
	try {
		await db
			.prepare(
				`INSERT INTO page_chat_threads (id, site_id, page_id, user_id, title, created_at, updated_at)
				 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)`
			)
			.bind(id, entry.siteId, entry.pageId, entry.userId, title, now, now)
			.run();
		return {
			id,
			siteId: entry.siteId,
			pageId: entry.pageId,
			userId: entry.userId,
			title,
			messageCount: 0,
			createdAt: now,
			updatedAt: now
		};
	} catch (err) {
		if (isMissingSchemaError(err)) return null;
		throw err;
	}
}

export async function touchPageChatThread(
	db: D1Like,
	siteId: string,
	pageId: string,
	threadId: string,
	updatedAt: string,
	fallbackTitle?: string
): Promise<void> {
	if (!threadId || threadId === LEGACY_THREAD_ID) return;
	const cleanTitle = fallbackTitle ? buildThreadTitle(fallbackTitle) : '';
	try {
		await db
			.prepare(
				`UPDATE page_chat_threads
				 SET updated_at = ?1,
				     title = CASE WHEN title = '' THEN ?2 ELSE title END
				 WHERE id = ?3 AND site_id = ?4 AND page_id = ?5`
			)
			.bind(updatedAt, cleanTitle, threadId, siteId, pageId)
			.run();
	} catch (err) {
		if (!isMissingSchemaError(err)) throw err;
	}
}

export async function threadExistsForPage(
	db: D1Like,
	siteId: string,
	pageId: string,
	threadId: string
): Promise<boolean> {
	if (threadId === LEGACY_THREAD_ID) return true;
	try {
		const row = await db
			.prepare('SELECT id FROM page_chat_threads WHERE id = ?1 AND site_id = ?2 AND page_id = ?3 LIMIT 1')
			.bind(threadId, siteId, pageId)
			.first<{ id: string }>();
		return Boolean(row);
	} catch (err) {
		if (isMissingSchemaError(err)) return false;
		throw err;
	}
}

export async function deletePageChatThread(
	db: D1Like,
	siteId: string,
	pageId: string,
	threadId: string
): Promise<void> {
	if (threadId === LEGACY_THREAD_ID) {
		try {
			await db
				.prepare('DELETE FROM page_chat_messages WHERE site_id = ?1 AND page_id = ?2 AND thread_id IS NULL')
				.bind(siteId, pageId)
				.run();
		} catch (err) {
			if (!isMissingSchemaError(err)) throw err;
			await clearPageChatMessages(db, siteId, pageId);
		}
		return;
	}

	try {
		await db
			.prepare('DELETE FROM page_chat_messages WHERE site_id = ?1 AND page_id = ?2 AND thread_id = ?3')
			.bind(siteId, pageId, threadId)
			.run();
		await db
			.prepare('DELETE FROM page_chat_threads WHERE id = ?1 AND site_id = ?2 AND page_id = ?3')
			.bind(threadId, siteId, pageId)
			.run();
	} catch (err) {
		if (!isMissingSchemaError(err)) throw err;
	}
}

export async function listPageChatMessages(
	db: D1Like,
	siteId: string,
	pageId: string,
	limit = 40,
	threadId?: string | null
): Promise<PageChatMessage[]> {
	const safeLimit = Math.max(1, Math.min(limit, 100));
	const filterLegacy = threadId === LEGACY_THREAD_ID;
	const filterThread = typeof threadId === 'string' && threadId.length > 0 && !filterLegacy ? threadId : null;

	try {
		if (filterLegacy) {
			const { results } = await db
				.prepare(
					`SELECT id, site_id, page_id, thread_id, user_id, role, content, provider, model, input_tokens, output_tokens, cache_read_tokens, cache_write_tokens, edits_count, created_at
					 FROM page_chat_messages
					 WHERE site_id = ?1 AND page_id = ?2 AND thread_id IS NULL
					 ORDER BY created_at DESC
					 LIMIT ?3`
				)
				.bind(siteId, pageId, safeLimit)
				.all<MessageRow>();
			return (results ?? []).map(mapRow).reverse();
		}

		if (filterThread) {
			const { results } = await db
				.prepare(
					`SELECT id, site_id, page_id, thread_id, user_id, role, content, provider, model, input_tokens, output_tokens, cache_read_tokens, cache_write_tokens, edits_count, created_at
					 FROM page_chat_messages
					 WHERE site_id = ?1 AND page_id = ?2 AND thread_id = ?3
					 ORDER BY created_at DESC
					 LIMIT ?4`
				)
				.bind(siteId, pageId, filterThread, safeLimit)
				.all<MessageRow>();
			return (results ?? []).map(mapRow).reverse();
		}

		const { results } = await db
			.prepare(
				`SELECT id, site_id, page_id, thread_id, user_id, role, content, provider, model, input_tokens, output_tokens, cache_read_tokens, cache_write_tokens, edits_count, created_at
				 FROM page_chat_messages
				 WHERE site_id = ?1 AND page_id = ?2
				 ORDER BY created_at DESC
				 LIMIT ?3`
			)
			.bind(siteId, pageId, safeLimit)
			.all<MessageRow>();
		return (results ?? []).map(mapRow).reverse();
	} catch (err) {
		if (!isMissingSchemaError(err)) throw err;
		const { results } = await db
			.prepare(
				`SELECT id, site_id, page_id, user_id, role, content, provider, model, input_tokens, output_tokens, edits_count, created_at
				 FROM page_chat_messages
				 WHERE site_id = ?1 AND page_id = ?2
				 ORDER BY created_at DESC
				 LIMIT ?3`
			)
			.bind(siteId, pageId, safeLimit)
			.all<MessageRow>();
		return (results ?? []).map(mapRow).reverse();
	}
}

export async function appendPageChatMessage(
	db: D1Like,
	entry: Omit<PageChatMessage, 'id' | 'createdAt'> & { id?: string; createdAt?: string }
): Promise<PageChatMessage> {
	const id = entry.id ?? crypto.randomUUID();
	const createdAt = entry.createdAt ?? new Date().toISOString();
	const safeInput = Math.max(0, Math.round(entry.inputTokens));
	const safeOutput = Math.max(0, Math.round(entry.outputTokens));
	const safeCacheRead = Math.max(0, Math.round(entry.cacheReadTokens ?? 0));
	const safeCacheWrite = Math.max(0, Math.round(entry.cacheWriteTokens ?? 0));
	const safeEdits = Math.max(0, Math.round(entry.editsCount));
	const storedThreadId = entry.threadId && entry.threadId !== LEGACY_THREAD_ID ? entry.threadId : null;

	try {
		await db
			.prepare(
				`INSERT INTO page_chat_messages
				 (id, site_id, page_id, thread_id, user_id, role, content, provider, model, input_tokens, output_tokens, cache_read_tokens, cache_write_tokens, edits_count, created_at)
				 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15)`
			)
			.bind(
				id,
				entry.siteId,
				entry.pageId,
				storedThreadId,
				entry.userId,
				entry.role,
				entry.content,
				entry.provider,
				entry.model,
				safeInput,
				safeOutput,
				safeCacheRead,
				safeCacheWrite,
				safeEdits,
				createdAt
			)
			.run();
	} catch (err) {
		if (!isMissingSchemaError(err)) throw err;
		try {
			await db
				.prepare(
					`INSERT INTO page_chat_messages
					 (id, site_id, page_id, user_id, role, content, provider, model, input_tokens, output_tokens, cache_read_tokens, cache_write_tokens, edits_count, created_at)
					 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14)`
				)
				.bind(
					id,
					entry.siteId,
					entry.pageId,
					entry.userId,
					entry.role,
					entry.content,
					entry.provider,
					entry.model,
					safeInput,
					safeOutput,
					safeCacheRead,
					safeCacheWrite,
					safeEdits,
					createdAt
				)
				.run();
		} catch (innerErr) {
			if (!isMissingSchemaError(innerErr)) throw innerErr;
			await db
				.prepare(
					`INSERT INTO page_chat_messages
					 (id, site_id, page_id, user_id, role, content, provider, model, input_tokens, output_tokens, edits_count, created_at)
					 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12)`
				)
				.bind(
					id,
					entry.siteId,
					entry.pageId,
					entry.userId,
					entry.role,
					entry.content,
					entry.provider,
					entry.model,
					safeInput,
					safeOutput,
					safeEdits,
					createdAt
				)
				.run();
		}
	}

	return {
		...entry,
		id,
		threadId: storedThreadId,
		inputTokens: safeInput,
		outputTokens: safeOutput,
		cacheReadTokens: safeCacheRead,
		cacheWriteTokens: safeCacheWrite,
		editsCount: safeEdits,
		createdAt
	};
}

export async function clearPageChatMessages(db: D1Like, siteId: string, pageId: string): Promise<void> {
	await db
		.prepare('DELETE FROM page_chat_messages WHERE site_id = ?1 AND page_id = ?2')
		.bind(siteId, pageId)
		.run();
	try {
		await db
			.prepare('DELETE FROM page_chat_threads WHERE site_id = ?1 AND page_id = ?2')
			.bind(siteId, pageId)
			.run();
	} catch (err) {
		if (!isMissingSchemaError(err)) throw err;
	}
}

export async function getMonthlyAiUsage(db: D1Like, siteId: string, now = new Date()): Promise<MonthlyAiUsage> {
	const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)).toISOString();
	let rows: Array<{
		model: string;
		calls: number;
		input_tokens: number | null;
		output_tokens: number | null;
		cache_read_tokens?: number | null;
		cache_write_tokens?: number | null;
	}> = [];

	try {
		const { results } = await db
			.prepare(
				`SELECT model, COUNT(*) AS calls,
				        SUM(input_tokens) AS input_tokens,
				        SUM(output_tokens) AS output_tokens,
				        SUM(cache_read_tokens) AS cache_read_tokens,
				        SUM(cache_write_tokens) AS cache_write_tokens
				 FROM page_chat_messages
				 WHERE site_id = ?1 AND role = 'assistant' AND created_at >= ?2
				 GROUP BY model`
			)
			.bind(siteId, monthStart)
			.all<{
				model: string;
				calls: number;
				input_tokens: number | null;
				output_tokens: number | null;
				cache_read_tokens: number | null;
				cache_write_tokens: number | null;
			}>();
		rows = results ?? [];
	} catch (err) {
		if (!isMissingSchemaError(err)) throw err;
		const { results } = await db
			.prepare(
				`SELECT model, COUNT(*) AS calls,
				        SUM(input_tokens) AS input_tokens,
				        SUM(output_tokens) AS output_tokens
				 FROM page_chat_messages
				 WHERE site_id = ?1 AND role = 'assistant' AND created_at >= ?2
				 GROUP BY model`
			)
			.bind(siteId, monthStart)
			.all<{ model: string; calls: number; input_tokens: number | null; output_tokens: number | null }>();
		rows = results ?? [];
	}

	let calls = 0;
	let inputTokens = 0;
	let outputTokens = 0;
	let cacheReadTokens = 0;
	let cacheWriteTokens = 0;
	let estimatedCostUsd = 0;

	for (const row of rows) {
		const rowCalls = Number(row.calls ?? 0);
		const rowIn = Number(row.input_tokens ?? 0);
		const rowOut = Number(row.output_tokens ?? 0);
		const rowCacheRead = Number(row.cache_read_tokens ?? 0);
		const rowCacheWrite = Number(row.cache_write_tokens ?? 0);
		calls += rowCalls;
		inputTokens += rowIn;
		outputTokens += rowOut;
		cacheReadTokens += rowCacheRead;
		cacheWriteTokens += rowCacheWrite;
		estimatedCostUsd += estimateTokenCostUsd(row.model, rowIn, rowOut, {
			cacheReadTokens: rowCacheRead,
			cacheWriteTokens: rowCacheWrite
		});
	}

	return { calls, inputTokens, outputTokens, cacheReadTokens, cacheWriteTokens, estimatedCostUsd };
}
