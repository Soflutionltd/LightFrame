/**
 * LIGHTFRAME — Test de clé API IA et récupération des modèles réels (coût 0 token).
 * POST /api/sites/:siteId/ai-settings/probe
 */

import { env } from 'cloudflare:workers';
import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { isAiKeyProvider, isValidModelId, modelDisplayLabel, presetsForProvider } from '#lib/ai/models.js';
import { getServerD1 } from '#lib/db/server.js';
import { probeAiProvider } from '#lib/server/ai-chat/probe.js';
import { getDecryptedProviderKey, resolveSiteAiRuntime, saveSiteAiSettings } from '#lib/server/ai-chat/settings.js';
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

export const POST: RequestHandler = async ({ params, request, locals }) => {
	await requireSiteAccess({ locals }, params.siteId, 'admin');
	const db = getServerD1();
	if (!db) throw error(503, m.aichat_err_unavailable());

	const body = (await request.json().catch(() => null)) as {
		provider?: unknown;
		apiKey?: unknown;
		save?: unknown;
		model?: unknown;
	} | null;

	if (!body || !isAiKeyProvider(body.provider)) {
		throw error(400, m.common_invalid_request());
	}

	const instanceSecret = readEnvString('BETTER_AUTH_SECRET') ?? '';
	const providedKey = typeof body.apiKey === 'string' ? body.apiKey.trim() : '';
	const effectiveKey =
		providedKey || (await getDecryptedProviderKey(db, params.siteId, body.provider, instanceSecret)) || '';

	const probe = await probeAiProvider({
		provider: body.provider,
		apiKey: effectiveKey
	});

	if (!probe.ok || body.save !== true) {
		return json({ probe });
	}

	const requestedModel = typeof body.model === 'string' && isValidModelId(body.model.trim()) ? body.model.trim() : '';
	const chosenModel = requestedModel || probe.models[0]?.id || '';

	const settings = await saveSiteAiSettings(
		db,
		params.siteId,
		{
			provider: body.provider,
			model: chosenModel,
			apiKey: providedKey,
			removeApiKey: false
		},
		instanceSecret
	);

	const runtime = await resolveSiteAiRuntime(db, params.siteId, {
		instanceSecret,
		envOpenAiKey: readEnvString('OPENAI_API_KEY'),
		hasWorkersAi: hasWorkersAi(),
		workersAiModel: readEnvString('AI_MODEL')
	});

	const config = runtime
		? {
				configured: true,
				provider: runtime.provider,
				model: runtime.model,
				modelLabel: modelDisplayLabel(runtime.provider, runtime.model),
				usingSiteKey: runtime.usingSiteKey,
				presets: presetsForProvider(runtime.provider),
				canConfigure: true
			}
		: null;

	return json({ probe, settings, config });
};
