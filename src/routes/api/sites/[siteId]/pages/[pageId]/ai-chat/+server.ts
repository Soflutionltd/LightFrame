/**
 * LIGHTFRAME — API du chat IA dans le constructeur de pages.
 * GET    /api/sites/:siteId/pages/:pageId/ai-chat -> historique de la page + modèle actif + conso mensuelle
 * POST   /api/sites/:siteId/pages/:pageId/ai-chat -> exécute un tour de chat, renvoie les nouveaux blocs
 * DELETE /api/sites/:siteId/pages/:pageId/ai-chat -> vide l'historique de cette page
 */

import { env } from 'cloudflare:workers';
import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { modelDisplayLabel, presetsForProvider } from '#lib/ai/models.js';
import { getServerD1 } from '#lib/db/server.js';
import { runBuilderChat, validateAndApplyBuilderEdits } from '#lib/server/ai-chat/engine.js';
import { resolveSiteAiRuntime } from '#lib/server/ai-chat/settings.js';
import {
	appendPageChatMessage,
	clearPageChatMessages,
	getMonthlyAiUsage,
	listPageChatMessages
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

export const GET: RequestHandler = async ({ params, locals }) => {
	const { role } = await requireSiteAccess({ locals }, params.siteId, 'author');
	const db = getServerD1();
	if (!db) {
		return json({
			messages: [],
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

	const [messages, runtime, usage] = await Promise.all([
		listPageChatMessages(db, params.siteId, params.pageId),
		resolveSiteAiRuntime(db, params.siteId, {
			instanceSecret: readEnvString('BETTER_AUTH_SECRET'),
			envOpenAiKey: readEnvString('OPENAI_API_KEY'),
			hasWorkersAi: Boolean(workersAiBinding()),
			workersAiModel: readEnvString('AI_MODEL')
		}),
		getMonthlyAiUsage(db, params.siteId)
	]);

	return json({
		messages,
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
		const userMessage = await appendPageChatMessage(db, {
			siteId: params.siteId,
			pageId: params.pageId,
			userId,
			role: 'user',
			content: message,
			provider: 'local',
			model: localModel,
			inputTokens: 0,
			outputTokens: 0,
			editsCount: 0,
			createdAt: new Date(nowMs).toISOString()
		});

		const assistantMessage = await appendPageChatMessage(db, {
			siteId: params.siteId,
			pageId: params.pageId,
			userId,
			role: 'assistant',
			content: rawReply || m.aichat_edits_applied({ count: applied.editsCount }),
			provider: 'local',
			model: localModel,
			inputTokens: inTok,
			outputTokens: outTok,
			editsCount: applied.editsCount,
			createdAt: new Date(nowMs + 1).toISOString()
		});

		const usage = await getMonthlyAiUsage(db, params.siteId);
		return json({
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
		listPageChatMessages(db, params.siteId, params.pageId, 20),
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
	const userMessage = await appendPageChatMessage(db, {
		siteId: params.siteId,
		pageId: params.pageId,
		userId,
		role: 'user',
		content: message,
		provider: runtime.provider,
		model: runtime.model,
		inputTokens: 0,
		outputTokens: 0,
		editsCount: 0,
		createdAt: new Date(nowMs).toISOString()
	});

	const assistantMessage = await appendPageChatMessage(db, {
		siteId: params.siteId,
		pageId: params.pageId,
		userId,
		role: 'assistant',
		content: result.reply,
		provider: runtime.provider,
		model: runtime.model,
		inputTokens: result.inputTokens,
		outputTokens: result.outputTokens,
		editsCount: result.editsCount,
		createdAt: new Date(nowMs + 1).toISOString()
	});

	const usage = await getMonthlyAiUsage(db, params.siteId);

	return json({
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

export const DELETE: RequestHandler = async ({ params, locals }) => {
	await requireSiteAccess({ locals }, params.siteId, 'author');
	const db = getServerD1();
	if (!db) throw error(503, m.aichat_err_unavailable());
	await assertPageInSite(db, params.siteId, params.pageId);
	await clearPageChatMessages(db, params.siteId, params.pageId);
	return json({ cleared: true });
};
