/**
 * LIGHTFRAME — API du chat IA dans le constructeur de pages.
 * GET    /api/sites/:siteId/pages/:pageId/ai-chat[?threadId=...] -> fils, historique actif, modèle et conso mensuelle
 * POST   /api/sites/:siteId/pages/:pageId/ai-chat -> exécute un tour dans le fil (ou en crée un), renvoie les blocs
 * DELETE /api/sites/:siteId/pages/:pageId/ai-chat[?threadId=...] -> supprime un fil ou tout l'historique de la page
 */

import { env } from 'cloudflare:workers';
import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { modelDisplayLabel, presetsForProvider } from '#lib/ai/models.js';
import { getServerD1 } from '#lib/db/server.js';
import { runBuilderChat, validateAndApplyBuilderEdits } from '#lib/server/ai-chat/engine.js';
import { resolveSiteAiRuntime } from '#lib/server/ai-chat/settings.js';
import {
	LEGACY_THREAD_ID,
	appendPageChatMessage,
	clearPageChatMessages,
	createPageChatThread,
	deletePageChatThread,
	getMonthlyAiUsage,
	listPageChatMessages,
	listPageChatThreads,
	threadExistsForPage,
	touchPageChatThread
} from '#lib/server/ai-chat/store.js';
import { getBrief } from '#lib/server/mcp/notebook.js';
import { requireSiteAccess } from '#lib/server/site-access.js';
import type { Block } from '#lib/types/widget.js';
import { roleAtLeast } from '#lib/utils/site-roles.js';
import { resolveSiteSettings } from '#lib/utils/site-settings.js';
import { m } from '#lib/paraglide/messages.js';

const MAX_MESSAGE_LENGTH = 4000;

function readEnvString(key: string): string | undefined {
	const value = (env as unknown as Record<string, unknown>)[key];
	return typeof value === 'string' && value.trim() !== '' ? value.trim() : undefined;
}

function workersAiBinding(): { run: (model: string, input: Record<string, unknown>) => Promise<unknown> } | undefined {
	const binding = (env as unknown as Record<string, unknown>).AI;
	if (binding && typeof (binding as { run?: unknown }).run === 'function') {
		return binding as { run: (model: string, input: Record<string, unknown>) => Promise<unknown> };
	}
	return undefined;
}

async function assertPageInSite(db: NonNullable<ReturnType<typeof getServerD1>>, siteId: string, pageId: string): Promise<void> {
	const row = await db
		.prepare('SELECT id FROM pages WHERE id = ?1 AND site_id = ?2 LIMIT 1')
		.bind(pageId, siteId)
		.first<{ id: string }>();
	if (!row) throw error(404, m.common_invalid_request());
}

export const GET: RequestHandler = async ({ params, url, locals }) => {
	const { role } = await requireSiteAccess({ locals }, params.siteId, 'author');
	const db = getServerD1();
	if (!db) {
		return json({
			messages: [],
			threads: [],
			activeThreadId: null,
			config: {
				configured: false,
				provider: 'workers-ai',
				model: '',
				modelLabel: '',
				usingSiteKey: false,
				presets: [],
				canConfigure: roleAtLeast(role, 'admin')
			},
			usage: { calls: 0, inputTokens: 0, outputTokens: 0, estimatedCostUsd: 0 }
		});
	}
	await assertPageInSite(db, params.siteId, params.pageId);

	const requestedThreadId = url.searchParams.get('threadId')?.trim() || null;

	const [threads, runtime, usage] = await Promise.all([
		listPageChatThreads(db, params.siteId, params.pageId),
		resolveSiteAiRuntime(db, params.siteId, {
			instanceSecret: readEnvString('BETTER_AUTH_SECRET'),
			envOpenAiKey: readEnvString('OPENAI_API_KEY'),
			hasWorkersAi: Boolean(workersAiBinding()),
			workersAiModel: readEnvString('AI_MODEL')
		}),
		getMonthlyAiUsage(db, params.siteId)
	]);

	let activeThreadId: string | null = null;
	if (requestedThreadId === 'new') {
		activeThreadId = null;
	} else if (requestedThreadId && threads.some((t) => t.id === requestedThreadId)) {
		activeThreadId = requestedThreadId;
	} else if (threads.length > 0) {
		activeThreadId = threads[0].id;
	}

	const messages = activeThreadId
		? await listPageChatMessages(db, params.siteId, params.pageId, 60, activeThreadId)
		: [];

	return json({
		messages,
		threads,
		activeThreadId,
		config: runtime
			? {
					configured: true,
					provider: runtime.provider,
					model: runtime.model,
					modelLabel: modelDisplayLabel(runtime.provider, runtime.model),
					usingSiteKey: runtime.usingSiteKey,
					presets: presetsForProvider(runtime.provider),
					canConfigure: roleAtLeast(role, 'admin')
				}
			: {
					configured: false,
					provider: 'workers-ai',
					model: '',
					modelLabel: '',
					usingSiteKey: false,
					presets: [],
					canConfigure: roleAtLeast(role, 'admin')
				},
		usage
	});
};

export const POST: RequestHandler = async ({ params, request, locals }) => {
	const { userId, site } = await requireSiteAccess({ locals }, params.siteId, 'author');
	const db = getServerD1();
	if (!db) throw error(503, m.aichat_err_unavailable());
	await assertPageInSite(db, params.siteId, params.pageId);

	const body = (await request.json().catch(() => null)) as {
		mode?: unknown;
		threadId?: unknown;
		message?: unknown;
		blocks?: unknown;
		selectedBlockId?: unknown;
		pageTitle?: unknown;
		pageSlug?: unknown;
		modelOverride?: unknown;
		reply?: unknown;
		edits?: unknown;
		model?: unknown;
		inputTokens?: unknown;
		outputTokens?: unknown;
	} | null;

	const message = typeof body?.message === 'string' ? body.message.trim() : '';
	if (!message) throw error(400, m.common_invalid_request());
	if (message.length > MAX_MESSAGE_LENGTH) {
		throw error(400, m.aichat_err_too_long({ max: MAX_MESSAGE_LENGTH }));
	}
	if (!Array.isArray(body?.blocks)) {
		throw error(400, m.common_invalid_request());
	}

	const requestedThreadId =
		typeof body.threadId === 'string' && body.threadId.trim() && body.threadId.trim() !== 'new'
			? body.threadId.trim()
			: null;

	async function ensureActiveThread(createdAtIso: string): Promise<string | null> {
		if (requestedThreadId) {
			const exists = await threadExistsForPage(db!, params.siteId, params.pageId, requestedThreadId);
			if (exists) return requestedThreadId;
		}
		const created = await createPageChatThread(db!, {
			siteId: params.siteId,
			pageId: params.pageId,
			userId,
			title: message,
			createdAt: createdAtIso
		});
		return created ? created.id : LEGACY_THREAD_ID;
	}

	// Mode IA locale (Ollama / LM Studio appelée par le navigateur) : le serveur valide les éditions et sauvegarde l'historique.
	if (body.mode === 'local-apply') {
		const localModel = typeof body.model === 'string' && body.model.trim() ? body.model.trim().slice(0, 120) : 'local';
		const rawReply = typeof body.reply === 'string' ? body.reply.trim() : '';
		const rawEdits = Array.isArray(body.edits) ? body.edits : [];
		const inTok = typeof body.inputTokens === 'number' && Number.isFinite(body.inputTokens) ? Math.max(0, Math.round(body.inputTokens)) : 0;
		const outTok = typeof body.outputTokens === 'number' && Number.isFinite(body.outputTokens) ? Math.max(0, Math.round(body.outputTokens)) : 0;

		let applied;
		try {
			applied = validateAndApplyBuilderEdits({
				blocks: body.blocks as Block[],
				edits: rawEdits,
				extensions: site.extensions,
				pageTitle: typeof body.pageTitle === 'string' ? body.pageTitle : '',
				pageSlug: typeof body.pageSlug === 'string' ? body.pageSlug : '/'
			});
		} catch (err) {
			throw error(400, err instanceof Error ? err.message : m.aichat_err_failed());
		}

		const nowMs = Date.now();
		const userIso = new Date(nowMs).toISOString();
		const assistantIso = new Date(nowMs + 1).toISOString();
		const activeThreadId = await ensureActiveThread(userIso);

		const userMessage = await appendPageChatMessage(db, {
			siteId: params.siteId,
			pageId: params.pageId,
			threadId: activeThreadId,
			userId,
			role: 'user',
			content: message,
			provider: 'local',
			model: localModel,
			inputTokens: 0,
			outputTokens: 0,
			editsCount: 0,
			createdAt: userIso
		});

		const assistantMessage = await appendPageChatMessage(db, {
			siteId: params.siteId,
			pageId: params.pageId,
			threadId: activeThreadId,
			userId,
			role: 'assistant',
			content: rawReply || m.aichat_edits_applied({ count: applied.editsCount }),
			provider: 'local',
			model: localModel,
			inputTokens: inTok,
			outputTokens: outTok,
			editsCount: applied.editsCount,
			createdAt: assistantIso
		});

		if (activeThreadId) {
			await touchPageChatThread(db, params.siteId, params.pageId, activeThreadId, assistantIso, message);
		}

		const [usage, threads] = await Promise.all([
			getMonthlyAiUsage(db, params.siteId),
			listPageChatThreads(db, params.siteId, params.pageId)
		]);

		return json({
			threadId: activeThreadId,
			threads,
			userMessage,
			assistantMessage,
			blocks: applied.blocks,
			touchedBlockId: applied.touchedBlockId,
			editsCount: applied.editsCount,
			provider: 'local',
			model: localModel,
			modelLabel: localModel,
			usage
		});
	}

	const runtime = await resolveSiteAiRuntime(db, params.siteId, {
		instanceSecret: readEnvString('BETTER_AUTH_SECRET'),
		envOpenAiKey: readEnvString('OPENAI_API_KEY'),
		hasWorkersAi: Boolean(workersAiBinding()),
		workersAiModel: readEnvString('AI_MODEL'),
		modelOverride: typeof body.modelOverride === 'string' ? body.modelOverride : null
	});

	if (!runtime) {
		throw error(503, m.aichat_err_not_configured());
	}

	const [history, siteBrief] = await Promise.all([
		requestedThreadId ? listPageChatMessages(db, params.siteId, params.pageId, 20, requestedThreadId) : Promise.resolve([]),
		getBrief(db, params.siteId).catch(() => '')
	]);

	const siteLanguage = resolveSiteSettings(site.settings).language;

	let result;
	try {
		result = await runBuilderChat({
			provider: runtime.provider,
			model: runtime.model,
			apiKey: runtime.apiKey,
			workersAi: workersAiBinding(),
			message,
			history: history.map((entry) => ({ role: entry.role, content: entry.content })),
			blocks: body.blocks as Block[],
			selectedBlockId: typeof body.selectedBlockId === 'string' ? body.selectedBlockId : null,
			pageTitle: typeof body.pageTitle === 'string' ? body.pageTitle : '',
			pageSlug: typeof body.pageSlug === 'string' ? body.pageSlug : '/',
			siteLanguage,
			siteBrief,
			extensions: site.extensions
		});
	} catch (err) {
		throw error(502, err instanceof Error ? err.message : m.aichat_err_failed());
	}

	const nowMs = Date.now();
	const userIso = new Date(nowMs).toISOString();
	const assistantIso = new Date(nowMs + 1).toISOString();
	const activeThreadId = await ensureActiveThread(userIso);

	const userMessage = await appendPageChatMessage(db, {
		siteId: params.siteId,
		pageId: params.pageId,
		threadId: activeThreadId,
		userId,
		role: 'user',
		content: message,
		provider: runtime.provider,
		model: runtime.model,
		inputTokens: 0,
		outputTokens: 0,
		editsCount: 0,
		createdAt: userIso
	});

	const assistantMessage = await appendPageChatMessage(db, {
		siteId: params.siteId,
		pageId: params.pageId,
		threadId: activeThreadId,
		userId,
		role: 'assistant',
		content: result.reply,
		provider: runtime.provider,
		model: runtime.model,
		inputTokens: result.inputTokens,
		outputTokens: result.outputTokens,
		cacheReadTokens: result.cacheReadTokens,
		cacheWriteTokens: result.cacheWriteTokens,
		editsCount: result.editsCount,
		createdAt: assistantIso
	});

	if (activeThreadId) {
		await touchPageChatThread(db, params.siteId, params.pageId, activeThreadId, assistantIso, message);
	}

	const [usage, threads] = await Promise.all([
		getMonthlyAiUsage(db, params.siteId),
		listPageChatThreads(db, params.siteId, params.pageId)
	]);

	return json({
		threadId: activeThreadId,
		threads,
		userMessage,
		assistantMessage,
		blocks: result.blocks,
		touchedBlockId: result.touchedBlockId,
		editsCount: result.editsCount,
		provider: runtime.provider,
		model: runtime.model,
		modelLabel: modelDisplayLabel(runtime.provider, runtime.model),
		usage
	});
};

export const DELETE: RequestHandler = async ({ params, url, locals }) => {
	await requireSiteAccess({ locals }, params.siteId, 'author');
	const db = getServerD1();
	if (!db) throw error(503, m.aichat_err_unavailable());
	await assertPageInSite(db, params.siteId, params.pageId);

	const threadId = url.searchParams.get('threadId')?.trim() || null;
	if (threadId) {
		await deletePageChatThread(db, params.siteId, params.pageId, threadId);
		const threads = await listPageChatThreads(db, params.siteId, params.pageId);
		return json({ cleared: true, threads });
	}

	await clearPageChatMessages(db, params.siteId, params.pageId);
	return json({ cleared: true, threads: [] });
};
