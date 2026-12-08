/**
 * LIGHTFRAME — Test de clé API (coût zéro) et chargement en direct des modèles d'un fournisseur.
 *
 * Appelle exclusivement les endpoints `/models` (lecture seule, aucun token consommé) côté serveur
 * afin que la clé ne transite jamais inutilement ni ne subisse de blocage CORS.
 */

import { presetsForProvider, type AiKeyProvider } from '#lib/ai/models.js';

export interface ProbedAiModel {
	id: string;
	label: string;
	recommended?: boolean;
}

export interface AiProviderProbeResult {
	ok: boolean;
	provider: AiKeyProvider;
	models: ProbedAiModel[];
	latencyMs: number;
	creditsRemainingUsd?: number | null;
	error?: string;
}

const OPENAI_EXCLUDED_PATTERNS = [
	/embedding/i,
	/whisper/i,
	/tts/i,
	/dall-e/i,
	/moderation/i,
	/transcribe/i,
	/audio/i,
	/realtime/i,
	/sora/i,
	/image/i,
	/search/i,
	/^babbage/i,
	/^davinci/i,
	/^text-/i
];

function isLikelyOpenAiChatModel(id: string): boolean {
	if (OPENAI_EXCLUDED_PATTERNS.some((pattern) => pattern.test(id))) return false;
	return /^(gpt-|o[1-9]|chatgpt-)/i.test(id);
}

/** Place les presets recommandés du fournisseur en tête, puis les autres modèles triés. */
function mergeWithPresets(provider: AiKeyProvider, liveModels: ProbedAiModel[]): ProbedAiModel[] {
	const presets = presetsForProvider(provider);
	const byId = new Map<string, ProbedAiModel>();

	for (const model of liveModels) {
		if (!byId.has(model.id)) {
			byId.set(model.id, model);
		}
	}

	const ordered: ProbedAiModel[] = [];
	const seen = new Set<string>();

	for (const preset of presets) {
		const live = byId.get(preset.id);
		if (live || liveModels.length === 0) {
			ordered.push({ id: preset.id, label: preset.label, recommended: true });
			seen.add(preset.id);
		}
	}

	for (const model of liveModels) {
		if (seen.has(model.id)) continue;
		seen.add(model.id);
		ordered.push(model);
	}

	return ordered;
}

function parseProviderError(status: number, body: unknown): string {
	const record = body && typeof body === 'object' ? (body as { error?: { message?: unknown } | string; message?: unknown }) : null;
	const detail =
		typeof record?.error === 'string'
			? record.error
			: typeof record?.error === 'object' && record.error && typeof record.error.message === 'string'
				? record.error.message
				: typeof record?.message === 'string'
					? record.message
					: '';
	if (status === 401 || status === 403) {
		return detail || 'Clé API refusée ou révoquée.';
	}
	return detail ? `HTTP ${status} : ${detail}` : `HTTP ${status}`;
}

export async function probeAiProvider(options: {
	provider: AiKeyProvider;
	apiKey: string;
	fetcher?: typeof fetch;
}): Promise<AiProviderProbeResult> {
	const fetcher = options.fetcher ?? fetch;
	const apiKey = options.apiKey.trim();
	const started = Date.now();

	if (!apiKey) {
		return {
			ok: false,
			provider: options.provider,
			models: [],
			latencyMs: 0,
			error: 'Clé API manquante.'
		};
	}

	try {
		if (options.provider === 'anthropic') {
			const res = await fetcher('https://api.anthropic.com/v1/models?limit=100', {
				headers: {
					'x-api-key': apiKey,
					'anthropic-version': '2023-06-01'
				}
			});
			const payload = (await res.json().catch(() => ({}))) as {
				data?: Array<{ id?: string; display_name?: string }>;
				error?: { message?: string };
			};
			const latencyMs = Math.max(1, Date.now() - started);
			if (!res.ok) {
				return { ok: false, provider: 'anthropic', models: [], latencyMs, error: parseProviderError(res.status, payload) };
			}
			const live = (payload.data ?? [])
				.filter((item): item is { id: string; display_name?: string } => typeof item.id === 'string' && item.id.length > 0)
				.map((item) => ({ id: item.id, label: item.display_name?.trim() || item.id }));
			return { ok: true, provider: 'anthropic', models: mergeWithPresets('anthropic', live), latencyMs };
		}

		if (options.provider === 'openai') {
			const res = await fetcher('https://api.openai.com/v1/models', {
				headers: { authorization: `Bearer ${apiKey}` }
			});
			const payload = (await res.json().catch(() => ({}))) as {
				data?: Array<{ id?: string; created?: number }>;
				error?: { message?: string };
			};
			const latencyMs = Math.max(1, Date.now() - started);
			if (!res.ok) {
				return { ok: false, provider: 'openai', models: [], latencyMs, error: parseProviderError(res.status, payload) };
			}
			const live = (payload.data ?? [])
				.filter((item): item is { id: string; created?: number } => typeof item.id === 'string' && isLikelyOpenAiChatModel(item.id))
				.sort((a, b) => (b.created ?? 0) - (a.created ?? 0))
				.slice(0, 80)
				.map((item) => ({ id: item.id, label: item.id }));
			return { ok: true, provider: 'openai', models: mergeWithPresets('openai', live), latencyMs };
		}

		if (options.provider === 'openrouter') {
			const [keyRes, modelsRes] = await Promise.all([
				fetcher('https://openrouter.ai/api/v1/key', {
					headers: { authorization: `Bearer ${apiKey}` }
				}),
				fetcher('https://openrouter.ai/api/v1/models', {
					headers: { authorization: `Bearer ${apiKey}` }
				})
			]);
			const keyPayload = (await keyRes.json().catch(() => ({}))) as {
				data?: { limit_remaining?: number | null };
				error?: { message?: string };
			};
			const latencyMs = Math.max(1, Date.now() - started);
			if (!keyRes.ok) {
				return { ok: false, provider: 'openrouter', models: [], latencyMs, error: parseProviderError(keyRes.status, keyPayload) };
			}
			const modelsPayload = (await modelsRes.json().catch(() => ({}))) as {
				data?: Array<{ id?: string; name?: string }>;
			};
			const live = (modelsPayload.data ?? [])
				.filter((item): item is { id: string; name?: string } => typeof item.id === 'string' && item.id.length > 0)
				.slice(0, 200)
				.map((item) => ({ id: item.id, label: item.name?.trim() || item.id }));
			const remaining =
				typeof keyPayload.data?.limit_remaining === 'number' && Number.isFinite(keyPayload.data.limit_remaining)
					? keyPayload.data.limit_remaining
					: null;
			return {
				ok: true,
				provider: 'openrouter',
				models: mergeWithPresets('openrouter', live),
				latencyMs,
				creditsRemainingUsd: remaining
			};
		}

		// Google Gemini API
		const res = await fetcher('https://generativelanguage.googleapis.com/v1beta/models?pageSize=100', {
			headers: { 'x-goog-api-key': apiKey }
		});
		const payload = (await res.json().catch(() => ({}))) as {
			models?: Array<{ name?: string; displayName?: string; supportedGenerationMethods?: string[] }>;
			error?: { message?: string };
		};
		const latencyMs = Math.max(1, Date.now() - started);
		if (!res.ok) {
			return { ok: false, provider: 'gemini', models: [], latencyMs, error: parseProviderError(res.status, payload) };
		}
		const live = (payload.models ?? [])
			.filter(
				(item): item is { name: string; displayName?: string; supportedGenerationMethods?: string[] } =>
					typeof item.name === 'string' &&
					(item.supportedGenerationMethods ?? []).includes('generateContent') &&
					/gemini/i.test(item.name)
			)
			.map((item) => {
				const id = item.name.replace(/^models\//, '');
				return { id, label: item.displayName?.trim() || id };
			});
		return { ok: true, provider: 'gemini', models: mergeWithPresets('gemini', live), latencyMs };
	} catch (err) {
		return {
			ok: false,
			provider: options.provider,
			models: [],
			latencyMs: Math.max(1, Date.now() - started),
			error: err instanceof Error ? err.message : 'Erreur réseau.'
		};
	}
}
