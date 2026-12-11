/**
 * LIGHTFRAME — Fournisseurs et modèles IA pour le chat du constructeur.
 * Partagé entre le serveur et l'interface : aucun secret ici.
 *
 * Les utilisateurs peuvent connecter OpenRouter en un clic (OAuth PKCE), coller une clé
 * Anthropic, OpenAI ou Gemini (avec détection automatique, validation et chargement en direct
 * des modèles du compte), ou utiliser Workers AI inclus.
 */

export const AI_CHAT_PROVIDERS = ['openrouter', 'anthropic', 'openai', 'gemini', 'workers-ai'] as const;
export type AiChatProvider = (typeof AI_CHAT_PROVIDERS)[number];

export const AI_KEY_PROVIDERS = ['openrouter', 'anthropic', 'openai', 'gemini'] as const;
export type AiKeyProvider = (typeof AI_KEY_PROVIDERS)[number];

export interface AiModelPreset {
	id: string;
	provider: AiChatProvider;
	label: string;
	/** Prix public indicatif en USD par million de tokens (entrée / sortie). */
	inputPerMillionUsd: number;
	outputPerMillionUsd: number;
	/** Multiplicateur du tarif d'entrée pour les lectures en cache (défaut 0.1 = -90 %). */
	cacheReadMultiplier?: number;
	/** Multiplicateur du tarif d'entrée pour les écritures en cache (défaut 1.25 ; 1.0 sur Gemini). */
	cacheWriteMultiplier?: number;
}

export interface TokenCacheBreakdown {
	cacheReadTokens?: number;
	cacheWriteTokens?: number;
}

export interface AiProviderMetadata {
	id: AiChatProvider;
	/** URL officielle de la page de création / gestion des clés API (null pour Workers AI). */
	consoleKeysUrl: string | null;
	/** Vrai si le fournisseur prend en charge la connexion OAuth PKCE en un clic. */
	supportsOAuth: boolean;
	/** Préfixe indicatif d'une clé API pour le champ de saisie. */
	keyPlaceholder: string;
	/** Exemple d'identifiant de modèle pour le champ personnalisé. */
	exampleModel: string;
}

export const AI_PROVIDER_META: Record<AiChatProvider, AiProviderMetadata> = {
	openrouter: {
		id: 'openrouter',
		consoleKeysUrl: 'https://openrouter.ai/settings/keys',
		supportsOAuth: true,
		keyPlaceholder: 'sk-or-v1-...',
		exampleModel: 'anthropic/claude-sonnet-4.5'
	},
	anthropic: {
		id: 'anthropic',
		consoleKeysUrl: 'https://platform.claude.com/keys/api-keys',
		supportsOAuth: false,
		keyPlaceholder: 'sk-ant-api03-...',
		exampleModel: 'claude-opus-5-5'
	},
	openai: {
		id: 'openai',
		consoleKeysUrl: 'https://platform.openai.com/api-keys',
		supportsOAuth: false,
		keyPlaceholder: 'sk-proj-...',
		exampleModel: 'gpt-5.4-mini'
	},
	gemini: {
		id: 'gemini',
		consoleKeysUrl: 'https://aistudio.google.com/apikey',
		supportsOAuth: false,
		keyPlaceholder: 'AIza...',
		exampleModel: 'gemini-2.5-flash'
	},
	'workers-ai': {
		id: 'workers-ai',
		consoleKeysUrl: null,
		supportsOAuth: false,
		keyPlaceholder: '',
		exampleModel: '@cf/meta/llama-3.1-8b-instruct'
	}
};

export const AI_MODEL_PRESETS: readonly AiModelPreset[] = [
	// OpenRouter (multi-modèles via OAuth PKCE ou clé)
	{
		id: 'google/gemini-2.5-flash',
		provider: 'openrouter',
		label: 'Gemini 2.5 Flash (OpenRouter)',
		inputPerMillionUsd: 0.3,
		outputPerMillionUsd: 2.5,
		cacheReadMultiplier: 0.1,
		cacheWriteMultiplier: 1.0
	},
	{
		id: 'openai/gpt-5.4-mini',
		provider: 'openrouter',
		label: 'GPT-5.4 mini (OpenRouter)',
		inputPerMillionUsd: 0.75,
		outputPerMillionUsd: 4.5,
		cacheReadMultiplier: 0.1,
		cacheWriteMultiplier: 1.0
	},
	{
		id: 'anthropic/claude-sonnet-4.5',
		provider: 'openrouter',
		label: 'Claude Sonnet 4.5 (OpenRouter)',
		inputPerMillionUsd: 3.0,
		outputPerMillionUsd: 15.0,
		cacheReadMultiplier: 0.1,
		cacheWriteMultiplier: 1.25
	},
	{
		id: 'anthropic/claude-opus-4.5',
		provider: 'openrouter',
		label: 'Claude Opus 4.5 (OpenRouter)',
		inputPerMillionUsd: 5.0,
		outputPerMillionUsd: 25.0,
		cacheReadMultiplier: 0.1,
		cacheWriteMultiplier: 1.25
	},
	// Anthropic Claude API (https://platform.claude.com/docs/en/about-claude/pricing)
	{
		id: 'claude-haiku-5-5',
		provider: 'anthropic',
		label: 'Claude Haiku 5.5',
		inputPerMillionUsd: 0.1,
		outputPerMillionUsd: 0.5,
		cacheReadMultiplier: 0.1,
		cacheWriteMultiplier: 1.25
	},
	{
		id: 'claude-sonnet-5-5',
		provider: 'anthropic',
		label: 'Claude Sonnet 5.5',
		inputPerMillionUsd: 2.0,
		outputPerMillionUsd: 10.0,
		cacheReadMultiplier: 0.05,
		cacheWriteMultiplier: 1.25
	},
	{
		id: 'claude-opus-5-5',
		provider: 'anthropic',
		label: 'Claude Opus 5.5',
		inputPerMillionUsd: 4.0,
		outputPerMillionUsd: 20.0,
		cacheReadMultiplier: 0.05,
		cacheWriteMultiplier: 1.25
	},
	{
		id: 'claude-fable-5-2',
		provider: 'anthropic',
		label: 'Claude Fable 5.2',
		inputPerMillionUsd: 8.0,
		outputPerMillionUsd: 40.0,
		cacheReadMultiplier: 0.025,
		cacheWriteMultiplier: 1.25
	},
	// OpenAI API (https://developers.openai.com/api/docs/pricing)
	{
		id: 'gpt-5.4-nano',
		provider: 'openai',
		label: 'GPT-5.4 nano',
		inputPerMillionUsd: 0.2,
		outputPerMillionUsd: 1.25,
		cacheReadMultiplier: 0.1,
		cacheWriteMultiplier: 1.0
	},
	{
		id: 'gpt-5.4-mini',
		provider: 'openai',
		label: 'GPT-5.4 mini',
		inputPerMillionUsd: 0.75,
		outputPerMillionUsd: 4.5,
		cacheReadMultiplier: 0.1,
		cacheWriteMultiplier: 1.0
	},
	{
		id: 'gpt-5.2',
		provider: 'openai',
		label: 'GPT-5.2',
		inputPerMillionUsd: 1.75,
		outputPerMillionUsd: 14.0,
		cacheReadMultiplier: 0.1,
		cacheWriteMultiplier: 1.0
	},
	// Google Gemini API (https://aistudio.google.com/apikey)
	{
		id: 'gemini-2.5-flash-lite',
		provider: 'gemini',
		label: 'Gemini 2.5 Flash Lite',
		inputPerMillionUsd: 0.1,
		outputPerMillionUsd: 0.4,
		cacheReadMultiplier: 0.1,
		cacheWriteMultiplier: 1.0
	},
	{
		id: 'gemini-2.5-flash',
		provider: 'gemini',
		label: 'Gemini 2.5 Flash',
		inputPerMillionUsd: 0.3,
		outputPerMillionUsd: 2.5,
		cacheReadMultiplier: 0.1,
		cacheWriteMultiplier: 1.0
	},
	{
		id: 'gemini-2.5-pro',
		provider: 'gemini',
		label: 'Gemini 2.5 Pro',
		inputPerMillionUsd: 1.25,
		outputPerMillionUsd: 10.0,
		cacheReadMultiplier: 0.1,
		cacheWriteMultiplier: 1.0
	},
	// Cloudflare Workers AI (inclus)
	{
		id: '@cf/meta/llama-3.1-8b-instruct',
		provider: 'workers-ai',
		label: 'Llama 3.1 8B (Workers AI)',
		inputPerMillionUsd: 0.045,
		outputPerMillionUsd: 0.384
	}
];

export const DEFAULT_MODEL_BY_PROVIDER: Record<AiChatProvider, string> = {
	openrouter: 'google/gemini-2.5-flash',
	anthropic: 'claude-haiku-5-5',
	openai: 'gpt-5.4-nano',
	gemini: 'gemini-2.5-flash-lite',
	'workers-ai': '@cf/meta/llama-3.1-8b-instruct'
};

const MODEL_ID_PATTERN = /^[A-Za-z0-9._:@/-]{1,160}$/;

export function isAiChatProvider(value: unknown): value is AiChatProvider {
	return typeof value === 'string' && (AI_CHAT_PROVIDERS as readonly string[]).includes(value);
}

export function isAiKeyProvider(value: unknown): value is AiKeyProvider {
	return typeof value === 'string' && (AI_KEY_PROVIDERS as readonly string[]).includes(value);
}

export function isValidModelId(value: unknown): value is string {
	return typeof value === 'string' && MODEL_ID_PATTERN.test(value.trim());
}

export function presetsForProvider(provider: AiChatProvider): AiModelPreset[] {
	return AI_MODEL_PRESETS.filter((preset) => preset.provider === provider);
}

export function resolveModelId(provider: AiChatProvider, customModel?: string | null): string {
	const trimmed = customModel?.trim() ?? '';
	if (trimmed && isValidModelId(trimmed)) return trimmed;
	return DEFAULT_MODEL_BY_PROVIDER[provider];
}

export function modelDisplayLabel(provider: AiChatProvider, modelId: string): string {
	const preset = AI_MODEL_PRESETS.find((item) => item.id === modelId);
	if (preset) return preset.label;
	return modelId || DEFAULT_MODEL_BY_PROVIDER[provider];
}

export function estimateTokenCostUsd(
	modelId: string,
	inputTokens: number,
	outputTokens: number,
	cache?: TokenCacheBreakdown
): number {
	const preset = AI_MODEL_PRESETS.find((item) => item.id === modelId);
	if (!preset) return 0;
	const baseInput = Math.max(0, inputTokens);
	const cacheRead = Math.max(0, cache?.cacheReadTokens ?? 0);
	const cacheWrite = Math.max(0, cache?.cacheWriteTokens ?? 0);
	const readMult = preset.cacheReadMultiplier ?? 0.1;
	const writeMult = preset.cacheWriteMultiplier ?? 1.25;

	const inputCost = (baseInput / 1_000_000) * preset.inputPerMillionUsd;
	const cacheReadCost = (cacheRead / 1_000_000) * preset.inputPerMillionUsd * readMult;
	const cacheWriteCost = (cacheWrite / 1_000_000) * preset.inputPerMillionUsd * writeMult;
	const outputCost = (Math.max(0, outputTokens) / 1_000_000) * preset.outputPerMillionUsd;
	return inputCost + cacheReadCost + cacheWriteCost + outputCost;
}

/**
 * Reconnaît automatiquement le fournisseur à partir du préfixe officiel d'une clé API collée.
 * Retourne null si le format n'est pas distinctif.
 */
export function detectProviderFromApiKey(raw: string): AiKeyProvider | null {
	const trimmed = raw.trim();
	if (trimmed.length < 12) return null;
	if (trimmed.startsWith('sk-ant-')) return 'anthropic';
	if (trimmed.startsWith('sk-or-v1-') || trimmed.startsWith('sk-or-')) return 'openrouter';
	if (trimmed.startsWith('AIza')) return 'gemini';
	if (trimmed.startsWith('sk-proj-') || trimmed.startsWith('sk-svcacct-') || /^sk-[A-Za-z0-9_-]{20,}$/.test(trimmed)) {
		return 'openai';
	}
	return null;
}

/**
 * Construit un indice visuel sûr pour identifier une clé enregistrée sans jamais exposer le secret.
 * Ex. `sk-ant…a4f2`.
 */
export function maskApiKeyHint(raw: string): string {
	const trimmed = raw.trim();
	if (trimmed.length <= 10) return trimmed ? '••••' : '';
	const prefix = trimmed.slice(0, Math.min(6, trimmed.length - 4));
	const suffix = trimmed.slice(-4);
	return `${prefix}…${suffix}`;
}
