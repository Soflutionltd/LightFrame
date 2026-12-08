/**
 * LIGHTFRAME — Historique des conversations du chat constructeur et suivi de consommation (D1).
 */

import type { D1Like } from '#lib/db/d1-adapter.js';
import { estimateTokenCostUsd } from '#lib/ai/models.js';

export interface PageChatMessage {
	id: string;
	siteId: string;
	pageId: string;
	userId: string;
	role: 'user' | 'assistant';
	content: string;
	provider: string;
	model: string;
	inputTokens: number;
	outputTokens: number;
	editsCount: number;
	createdAt: string;
}

export interface MonthlyAiUsage {
	calls: number;
	inputTokens: number;
	outputTokens: number;
	estimatedCostUsd: number;
}

interface MessageRow {
	id: string;
	site_id: string;
	page_id: string;
	user_id: string;
	role: 'user' | 'assistant';
	content: string;
	provider: string;
	model: string;
	input_tokens: number;
	output_tokens: number;
	edits_count: number;
	created_at: string;
}

function mapRow(row: MessageRow): PageChatMessage {
	return {
		id: row.id,
		siteId: row.site_id,
		pageId: row.page_id,
		userId: row.user_id,
		role: row.role,
		content: row.content,
		provider: row.provider,
		model: row.model,
		inputTokens: Number(row.input_tokens ?? 0),
		outputTokens: Number(row.output_tokens ?? 0),
		editsCount: Number(row.edits_count ?? 0),
		createdAt: row.created_at
	};
}

export async function listPageChatMessages(
	db: D1Like,
	siteId: string,
	pageId: string,
	limit = 40
): Promise<PageChatMessage[]> {
	const safeLimit = Math.max(1, Math.min(limit, 100));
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

export async function appendPageChatMessage(
	db: D1Like,
	entry: Omit<PageChatMessage, 'id' | 'createdAt'> & { id?: string; createdAt?: string }
): Promise<PageChatMessage> {
	const id = entry.id ?? crypto.randomUUID();
	const createdAt = entry.createdAt ?? new Date().toISOString();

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
			Math.max(0, Math.round(entry.inputTokens)),
			Math.max(0, Math.round(entry.outputTokens)),
			Math.max(0, Math.round(entry.editsCount)),
			createdAt
		)
		.run();

	return { ...entry, id, createdAt };
}

export async function clearPageChatMessages(db: D1Like, siteId: string, pageId: string): Promise<void> {
	await db
		.prepare('DELETE FROM page_chat_messages WHERE site_id = ?1 AND page_id = ?2')
		.bind(siteId, pageId)
		.run();
}

export async function getMonthlyAiUsage(db: D1Like, siteId: string, now = new Date()): Promise<MonthlyAiUsage> {
	const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)).toISOString();
	const { results } = await db
		.prepare(
			`SELECT model, COUNT(*) AS calls, SUM(input_tokens) AS input_tokens, SUM(output_tokens) AS output_tokens
			 FROM page_chat_messages
			 WHERE site_id = ?1 AND role = 'assistant' AND created_at >= ?2
			 GROUP BY model`
		)
		.bind(siteId, monthStart)
		.all<{ model: string; calls: number; input_tokens: number | null; output_tokens: number | null }>();

	let calls = 0;
	let inputTokens = 0;
	let outputTokens = 0;
	let estimatedCostUsd = 0;

	for (const row of results ?? []) {
		const rowCalls = Number(row.calls ?? 0);
		const rowIn = Number(row.input_tokens ?? 0);
		const rowOut = Number(row.output_tokens ?? 0);
		calls += rowCalls;
		inputTokens += rowIn;
		outputTokens += rowOut;
		estimatedCostUsd += estimateTokenCostUsd(row.model, rowIn, rowOut);
	}

	return { calls, inputTokens, outputTokens, estimatedCostUsd };
}
