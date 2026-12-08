/**
 * LIGHTFRAME — Réglages IA du constructeur par site (admin du site uniquement).
 * GET   /api/sites/:siteId/ai-settings -> état complet des fournisseurs + clés enregistrées (indices masqués)
 * PATCH /api/sites/:siteId/ai-settings -> enregistre le fournisseur, le modèle et la clé chiffrée en D1.
 */

import { env } from 'cloudflare:workers';
import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { isAiChatProvider, isValidModelId, modelDisplayLabel, presetsForProvider } from '#lib/ai/models.js';
import { getServerD1 } from '#lib/db/server.js';
import { getSiteAiSettings, resolveSiteAiRuntime, saveSiteAiSettings } from '#lib/server/ai-chat/settings.js';
import { requireSiteAccess } from '#lib/server/site-access.js';
import { m } from '#lib/paraglide/messages.js';

function readEnvString(key: string): string | undefined {
	const value = (env as unknown as Record<string, unknown>)[key];
	return typeof value === 'string' && value.trim() !== '' ? value.trim() : undefined;
}

function hasWorkersAi(): boolean {
	const binding = (env as unknown as Record<string, unknown>).AI;
	return Boolean(binding && typeof (binding as { run?: unknown }).run === 'function');
}

async function buildConfigPayload(db: NonNullable<ReturnType<typeof getServerD1>>, siteId: string, fallbackProvider: Parameters<typeof presetsForProvider>[0], fallbackModel: string) {
	const runtime = await resolveSiteAiRuntime(db, siteId, {
		instanceSecret: readEnvString('BETTER_AUTH_SECRET'),
		envOpenAiKey: readEnvString('OPENAI_API_KEY'),
		hasWorkersAi: hasWorkersAi(),
		workersAiModel: readEnvString('AI_MODEL')
	});

	return runtime
		? {
				configured: true,
				provider: runtime.provider,
				model: runtime.model,
				modelLabel: modelDisplayLabel(runtime.provider, runtime.model),
				usingSiteKey: runtime.usingSiteKey,
				presets: presetsForProvider(runtime.provider),
				canConfigure: true
			}
		: {
				configured: false,
				provider: fallbackProvider,
				model: fallbackModel,
				modelLabel: fallbackModel ? modelDisplayLabel(fallbackProvider, fallbackModel) : '',
				usingSiteKey: false,
				presets: presetsForProvider(fallbackProvider),
				canConfigure: true
			};
}

export const GET: RequestHandler = async ({ params, locals }) => {
	await requireSiteAccess({ locals }, params.siteId, 'admin');
	const db = getServerD1();
	if (!db) throw error(503, m.aichat_err_unavailable());

	const settings = await getSiteAiSettings(db, params.siteId);
	const config = await buildConfigPayload(db, params.siteId, settings.provider, settings.model);
	return json({ settings, config });
};

export const PATCH: RequestHandler = async ({ params, request, locals }) => {
	await requireSiteAccess({ locals }, params.siteId, 'admin');
	const db = getServerD1();
	if (!db) throw error(503, m.aichat_err_unavailable());

	const body = (await request.json().catch(() => null)) as {
		provider?: unknown;
		model?: unknown;
		apiKey?: unknown;
		removeApiKey?: unknown;
	} | null;

	if (!body || !isAiChatProvider(body.provider)) {
		throw error(400, m.common_invalid_request());
	}

	const model = typeof body.model === 'string' ? body.model.trim() : '';
	if (model && !isValidModelId(model)) {
		throw error(400, m.common_invalid_request());
	}

	const apiKey = typeof body.apiKey === 'string' ? body.apiKey.trim() : '';
	const removeApiKey = body.removeApiKey === true;
	const instanceSecret = readEnvString('BETTER_AUTH_SECRET') ?? '';

	let settings;
	try {
		settings = await saveSiteAiSettings(
			db,
			params.siteId,
			{
				provider: body.provider,
				model,
				apiKey,
				removeApiKey
			},
			instanceSecret
		);
	} catch (err) {
		throw error(400, err instanceof Error ? err.message : m.common_invalid_request());
	}

	const config = await buildConfigPayload(db, params.siteId, body.provider, model);
	return json({ settings, config });
};
