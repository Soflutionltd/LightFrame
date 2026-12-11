/**
 * LIGHTFRAME — Détection automatique et appel direct d'une IA locale
 * (oMLX, Ollama, LM Studio, llama-server, Jan, ou tout serveur OpenAI-compatible).
 *
 * Stocké uniquement dans le navigateur (localStorage, par site) car un Worker Cloudflare distant
 * ne peut pas joindre 127.0.0.1 sur l'ordinateur de l'utilisateur.
 * Utilise `targetAddressSpace: 'loopback'` (Chrome Local Network Access 2026) pour autoriser
 * proprement les appels depuis un site HTTPS vers la machine locale.
 */

import { ENGINE_BOUNDARY_RULE } from '#lib/ai/engine-boundary.js';
import type { ExtensionId } from '#lib/extensions/index.js';
import { isComponentAvailable } from '#lib/extensions/index.js';
import type { Block } from '#lib/types/widget.js';
import { widgetDefinitions } from '#lib/utils/widgets.js';

export type LocalAiPresetId = 'omlx' | 'ollama' | 'lmstudio' | 'llamacpp' | 'jan';

export interface LocalAiConfig {
	enabled: boolean;
	baseUrl: string;
	model: string;
	apiKey: string;
	/** Identifiant indicatif du serveur détecté (pour afficher « oMLX » / « Ollama » dans la barre). */
	serverLabel?: string;
}

export interface LocalAiPreset {
	id: LocalAiPresetId;
	label: string;
	port: number;
	baseUrl: string;
	/** Adresses alternatives testées automatiquement si la principale ne répond pas. */
	fallbackUrls?: readonly string[];
	defaultModel: string;
	/** URL d'interface locale éventuelle (ex. tableau de bord oMLX). */
	adminUrl?: string;
}

export type LocalServerScanStatus = 'ready' | 'auth_required' | 'cors_blocked' | 'unreachable';

export interface LocalServerScanResult {
	presetId: LocalAiPresetId;
	label: string;
	baseUrl: string;
	port: number;
	status: LocalServerScanStatus;
	models: string[];
	latencyMs: number;
	adminUrl?: string;
	/** Commande ou action directe pour débloquer CORS lorsque `status === 'cors_blocked'`. */
	corsFixCommand?: string;
}

export const LOCAL_AI_PRESETS: readonly LocalAiPreset[] = [
	{
		id: 'omlx',
		label: 'oMLX',
		port: 8000,
		baseUrl: 'http://127.0.0.1:8000/v1',
		defaultModel: '',
		adminUrl: 'http://127.0.0.1:8000/admin'
	},
	{
		id: 'ollama',
		label: 'Ollama',
		port: 11434,
		baseUrl: 'http://127.0.0.1:11434/v1',
		defaultModel: 'qwen2.5-coder:14b'
	},
	{
		id: 'lmstudio',
		label: 'LM Studio',
		port: 1234,
		baseUrl: 'http://127.0.0.1:1234/v1',
		defaultModel: 'local-model'
	},
	{
		id: 'llamacpp',
		label: 'llama-server',
		port: 9931,
		baseUrl: 'http://127.0.0.1:9931/v1',
		fallbackUrls: ['http://127.0.0.1:8080/v1'],
		defaultModel: 'local-model'
	},
	{
		id: 'jan',
		label: 'Jan',
		port: 1337,
		baseUrl: 'http://127.0.0.1:1337/v1',
		defaultModel: 'local-model'
	}
];

export const DEFAULT_LOCAL_AI_CONFIG: LocalAiConfig = {
	enabled: false,
	baseUrl: 'http://127.0.0.1:8000/v1',
	model: '',
	apiKey: '',
	serverLabel: ''
};

const STORAGE_PREFIX = 'lf_local_ai_v1:';

type LoopbackRequestInit = RequestInit & { targetAddressSpace?: 'loopback' | 'local' };

function isLoopbackHost(url: string): boolean {
	try {
		const { hostname } = new URL(url);
		return hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '[::1]' || hostname === '::1';
	} catch {
		return false;
	}
}

function buildLocalInit(url: string, init: RequestInit = {}): LoopbackRequestInit {
	return isLoopbackHost(url) ? { ...init, targetAddressSpace: 'loopback' } : init;
}

export function normalizeLocalBaseUrl(raw: string): string {
	const trimmed = raw.trim().replace(/\/+$/, '');
	if (!trimmed) return DEFAULT_LOCAL_AI_CONFIG.baseUrl;
	return trimmed;
}

export function isAllowedLocalBaseUrl(raw: string): boolean {
	try {
		const parsed = new URL(raw);
		return parsed.protocol === 'http:' || parsed.protocol === 'https:';
	} catch {
		return false;
	}
}

export function buildCorsFixCommand(presetId: LocalAiPresetId, origin: string): string | undefined {
	const safeOrigin = origin && origin.startsWith('http') ? origin : 'https://votre-domaine.com';
	if (presetId === 'ollama') {
		return `launchctl setenv OLLAMA_ORIGINS "${safeOrigin}"`;
	}
	if (presetId === 'llamacpp') {
		return `llama-server --port 9931`;
	}
	return undefined;
}

export function loadLocalAiConfig(siteId: string): LocalAiConfig {
	if (typeof window === 'undefined' || !siteId) return { ...DEFAULT_LOCAL_AI_CONFIG };
	try {
		const raw = window.localStorage.getItem(`${STORAGE_PREFIX}${siteId}`);
		if (!raw) return { ...DEFAULT_LOCAL_AI_CONFIG };
		const parsed = JSON.parse(raw) as Partial<LocalAiConfig>;
		return {
			enabled: Boolean(parsed.enabled),
			baseUrl:
				typeof parsed.baseUrl === 'string' && parsed.baseUrl.trim()
					? normalizeLocalBaseUrl(parsed.baseUrl)
					: DEFAULT_LOCAL_AI_CONFIG.baseUrl,
			model: typeof parsed.model === 'string' ? parsed.model.trim() : '',
			apiKey: typeof parsed.apiKey === 'string' ? parsed.apiKey.trim() : '',
			serverLabel: typeof parsed.serverLabel === 'string' ? parsed.serverLabel.trim() : ''
		};
	} catch {
		return { ...DEFAULT_LOCAL_AI_CONFIG };
	}
}

export function saveLocalAiConfig(siteId: string, config: LocalAiConfig): LocalAiConfig {
	const normalized: LocalAiConfig = {
		enabled: Boolean(config.enabled),
		baseUrl: normalizeLocalBaseUrl(config.baseUrl),
		model: config.model.trim(),
		apiKey: config.apiKey.trim(),
		serverLabel: (config.serverLabel ?? '').trim()
	};
	if (typeof window !== 'undefined' && siteId) {
		try {
			window.localStorage.setItem(`${STORAGE_PREFIX}${siteId}`, JSON.stringify(normalized));
		} catch {
			// Quota ou mode privé : ignoré proprement.
		}
	}
	return normalized;
}

function withTimeout(ms: number): { signal: AbortSignal; clear: () => void } {
	const controller = new AbortController();
	const timer = setTimeout(() => controller.abort(), ms);
	return { signal: controller.signal, clear: () => clearTimeout(timer) };
}

export async function fetchLocalModels(
	baseUrl: string,
	apiKey = '',
	fetcher: typeof fetch = fetch,
	timeoutMs = 3000
): Promise<string[]> {
	const clean = normalizeLocalBaseUrl(baseUrl);
	if (!isAllowedLocalBaseUrl(clean)) return [];
	const headers: Record<string, string> = {};
	if (apiKey.trim()) headers.authorization = `Bearer ${apiKey.trim()}`;
	const timeout = withTimeout(timeoutMs);
	try {
		const response = await fetcher(`${clean}/models`, buildLocalInit(clean, { headers, signal: timeout.signal }));
		if (!response.ok) throw new Error(`HTTP ${response.status}`);
		const data = (await response.json()) as { data?: Array<{ id?: unknown }>; models?: Array<{ name?: unknown; id?: unknown }> };
		const fromOpenAi = (data.data ?? []).map((entry) => (typeof entry.id === 'string' ? entry.id.trim() : ''));
		const fromOllama = (data.models ?? []).map((entry) =>
			typeof entry.name === 'string' ? entry.name.trim() : typeof entry.id === 'string' ? entry.id.trim() : ''
		);
		const ids = [...fromOpenAi, ...fromOllama].filter((id) => id.length > 0);
		return [...new Set(ids)];
	} finally {
		timeout.clear();
	}
}

async function probeSingleLocalUrl(
	preset: LocalAiPreset,
	baseUrl: string,
	options: { apiKey?: string; origin?: string; timeoutMs: number; fetcher: typeof fetch }
): Promise<LocalServerScanResult> {
	const started = Date.now();
	const parsedPort = Number(new URL(baseUrl).port) || preset.port;
	const headers: Record<string, string> = {};
	if (options.apiKey?.trim()) headers.authorization = `Bearer ${options.apiKey.trim()}`;

	const timeout = withTimeout(options.timeoutMs);
	try {
		const response = await options.fetcher(`${baseUrl}/models`, buildLocalInit(baseUrl, { headers, signal: timeout.signal }));
		const latencyMs = Math.max(1, Date.now() - started);
		if (response.status === 401 || response.status === 403) {
			return {
				presetId: preset.id,
				label: preset.label,
				baseUrl,
				port: parsedPort,
				status: 'auth_required',
				models: [],
				latencyMs,
				adminUrl: preset.adminUrl
			};
		}
		if (response.ok) {
			const data = (await response.json().catch(() => ({}))) as {
				data?: Array<{ id?: unknown }>;
				models?: Array<{ name?: unknown; id?: unknown }>;
			};
			const ids = [
				...(data.data ?? []).map((entry) => (typeof entry.id === 'string' ? entry.id.trim() : '')),
				...(data.models ?? []).map((entry) =>
					typeof entry.name === 'string' ? entry.name.trim() : typeof entry.id === 'string' ? entry.id.trim() : ''
				)
			].filter((id) => id.length > 0);
			return {
				presetId: preset.id,
				label: preset.label,
				baseUrl,
				port: parsedPort,
				status: 'ready',
				models: [...new Set(ids)],
				latencyMs,
				adminUrl: preset.adminUrl
			};
		}
		return {
			presetId: preset.id,
			label: preset.label,
			baseUrl,
			port: parsedPort,
			status: 'unreachable',
			models: [],
			latencyMs,
			adminUrl: preset.adminUrl
		};
	} catch {
		// Sonde no-cors : une réponse opaque prouve qu'un serveur écoute bien sur ce port
		// mais refuse la lecture cross-origin (ex. Ollama sans OLLAMA_ORIGINS, LM Studio sans CORS).
		const probeTimeout = withTimeout(Math.min(options.timeoutMs, 800));
		try {
			const opaque = await options.fetcher(
				`${baseUrl}/models`,
				buildLocalInit(baseUrl, { mode: 'no-cors', signal: probeTimeout.signal })
			);
			const latencyMs = Math.max(1, Date.now() - started);
			if (opaque.type === 'opaque') {
				return {
					presetId: preset.id,
					label: preset.label,
					baseUrl,
					port: parsedPort,
					status: 'cors_blocked',
					models: [],
					latencyMs,
					adminUrl: preset.adminUrl,
					corsFixCommand: buildCorsFixCommand(preset.id, options.origin ?? '')
				};
			}
		} catch {
			// Port fermé ou bloqué par le navigateur.
		} finally {
			probeTimeout.clear();
		}
		return {
			presetId: preset.id,
			label: preset.label,
			baseUrl,
			port: parsedPort,
			status: 'unreachable',
			models: [],
			latencyMs: Math.max(1, Date.now() - started),
			adminUrl: preset.adminUrl
		};
	} finally {
		timeout.clear();
	}
}

/**
 * Scanne en parallèle les serveurs IA locaux courants (oMLX, Ollama, LM Studio, llama-server, Jan).
 * Classe les résultats : prêts en tête, puis clé requise, puis bloqués CORS, puis injoignables.
 */
export async function scanLocalAiServers(options?: {
	fetcher?: typeof fetch;
	timeoutMs?: number;
	origin?: string;
	apiKeys?: Partial<Record<LocalAiPresetId, string>>;
}): Promise<LocalServerScanResult[]> {
	const fetcher = options?.fetcher ?? fetch;
	const timeoutMs = options?.timeoutMs ?? 1200;
	const origin = options?.origin ?? (typeof window !== 'undefined' ? window.location.origin : '');

	const results = await Promise.all(
		LOCAL_AI_PRESETS.map(async (preset) => {
			const apiKey = options?.apiKeys?.[preset.id] ?? '';
			const primary = await probeSingleLocalUrl(preset, preset.baseUrl, { apiKey, origin, timeoutMs, fetcher });
			if (primary.status !== 'unreachable' || !preset.fallbackUrls?.length) {
				return primary;
			}
			for (const fallbackUrl of preset.fallbackUrls) {
				const alt = await probeSingleLocalUrl(preset, fallbackUrl, { apiKey, origin, timeoutMs, fetcher });
				if (alt.status !== 'unreachable') return alt;
			}
			return primary;
		})
	);

	const priority: Record<LocalServerScanStatus, number> = {
		ready: 0,
		auth_required: 1,
		cors_blocked: 2,
		unreachable: 3
	};
	return results.sort((a, b) => priority[a.status] - priority[b.status]);
}

export interface LocalChatRequest {
	config: LocalAiConfig;
	message: string;
	history: Array<{ role: 'user' | 'assistant'; content: string }>;
	blocks: Block[];
	selectedBlockId: string | null;
	pageTitle: string;
	pageSlug: string;
	extensions: readonly ExtensionId[];
	fetcher?: typeof fetch;
}

export interface LocalChatOutput {
	reply: string;
	edits: unknown[];
	inputTokens: number;
	outputTokens: number;
}

/** Extrait `{ reply, edits }` même si le modèle local entoure sa réponse de balises Markdown. */
export function parseLocalChatJson(raw: string): { reply: string; edits: unknown[] } {
	const trimmed = raw.trim();
	const stripped = trimmed
		.replace(/^```(?:json)?\s*/i, '')
		.replace(/\s*```$/, '')
		.trim();

	const tryParse = (candidate: string): { reply: string; edits: unknown[] } | null => {
		try {
			const parsed = JSON.parse(candidate) as { reply?: unknown; edits?: unknown };
			if (parsed && typeof parsed === 'object') {
				const reply = typeof parsed.reply === 'string' ? parsed.reply.trim() : '';
				const edits = Array.isArray(parsed.edits) ? parsed.edits : [];
				if (reply || edits.length > 0) return { reply: reply || 'OK', edits };
			}
		} catch {
			return null;
		}
		return null;
	};

	const direct = tryParse(stripped);
	if (direct) return direct;

	const firstBrace = stripped.indexOf('{');
	const lastBrace = stripped.lastIndexOf('}');
	if (firstBrace >= 0 && lastBrace > firstBrace) {
		const sliced = tryParse(stripped.slice(firstBrace, lastBrace + 1));
		if (sliced) return sliced;
	}

	return { reply: trimmed || 'OK', edits: [] };
}

export async function runLocalBuilderChat(req: LocalChatRequest): Promise<LocalChatOutput> {
	const clean = normalizeLocalBaseUrl(req.config.baseUrl);
	if (!isAllowedLocalBaseUrl(clean)) {
		throw new Error('URL locale invalide.');
	}
	if (!req.config.model.trim()) {
		throw new Error('Modèle local manquant.');
	}

	const catalog = widgetDefinitions
		.filter((widget) => isComponentAvailable(widget.name, req.extensions))
		.map((widget) => {
			const propKeys = Object.keys(widget.defaultProps).join(', ');
			const styleKeys = Object.keys(widget.defaultStyles).join(', ');
			return `- ${widget.name}${widget.isContainer ? ' (container)' : ''}: props=[${propKeys}] styles=[${styleKeys}]`;
		})
		.join('\n');

	const systemPrompt = [
		'You are the live page-builder assistant inside LightFrame CMS.',
		`${ENGINE_BOUNDARY_RULE} When refusing, return {"reply": "...", "edits": []}.`,
		'Reply in the same language as the user, concisely.',
		req.pageTitle ? `Current page: "${req.pageTitle}" (slug: ${req.pageSlug || '/'}).` : '',
		req.selectedBlockId ? `Currently selected block id: ${req.selectedBlockId}.` : '',
		`Available widgets:\n${catalog}`,
		'Always respond ONLY with a single JSON object matching: {"reply": "short explanation", "edits": [...]}.',
		'Each edit object uses one op: "update" ({op:"update", block_id, props?, styles?}), "insert" ({op:"insert", block:{component,props,styles}, parent_id?, index?}), "remove" ({op:"remove", block_id}), "move" ({op:"move", block_id, parent_id?, index}).',
		'If no block change is needed, return {"reply": "...", "edits": []}.',
		`Current page blocks JSON:\n${JSON.stringify(req.blocks)}`
	]
		.filter(Boolean)
		.join('\n\n');

	const headers: Record<string, string> = { 'content-type': 'application/json' };
	if (req.config.apiKey.trim()) {
		headers.authorization = `Bearer ${req.config.apiKey.trim()}`;
	}

	const fetcher = req.fetcher ?? fetch;
	const response = await fetcher(
		`${clean}/chat/completions`,
		buildLocalInit(clean, {
			method: 'POST',
			headers,
			body: JSON.stringify({
				model: req.config.model.trim(),
				temperature: 0.3,
				messages: [
					{ role: 'system', content: systemPrompt },
					...req.history.slice(-12),
					{ role: 'user', content: req.message }
				]
			})
		})
	);

	if (!response.ok) {
		const detail = await response.text().catch(() => '');
		throw new Error(detail ? `HTTP ${response.status}: ${detail.slice(0, 160)}` : `HTTP ${response.status}`);
	}

	const data = (await response.json()) as {
		choices?: Array<{ message?: { content?: string | null } }>;
		usage?: { prompt_tokens?: number; completion_tokens?: number };
	};
	const rawText = data.choices?.[0]?.message?.content ?? '';
	const parsed = parseLocalChatJson(rawText);

	return {
		reply: parsed.reply,
		edits: parsed.edits,
		inputTokens: data.usage?.prompt_tokens ?? 0,
		outputTokens: data.usage?.completion_tokens ?? 0
	};
}

export interface LocalExtensionToolCall {
	name: string;
	arguments: Record<string, unknown>;
}

export interface LocalExtensionChatRequest {
	config: LocalAiConfig;
	contextLabel: string;
	message: string;
	history: readonly { role: 'user' | 'assistant'; content: string }[];
	tools: readonly { name: string; description: string; inputSchema: Record<string, unknown> }[];
	fetcher?: typeof fetch;
}

/**
 * Runs a turn against a local OpenAI-compatible server (oMLX, Ollama, LM Studio…) for an extension.
 * Tool execution still happens server-side through LightFrame with full RBAC enforcement.
 */
export async function runLocalExtensionChat(req: LocalExtensionChatRequest): Promise<{
	reply: string;
	toolCalls: LocalExtensionToolCall[];
	inputTokens: number;
	outputTokens: number;
}> {
	const clean = normalizeLocalBaseUrl(req.config.baseUrl);
	if (!clean) throw new Error('Adresse du serveur local invalide.');
	if (!req.config.model.trim()) throw new Error('Choisissez un modèle local.');

	const toolLines = req.tools
		.map((t) => `- ${t.name}: ${t.description} | schema=${JSON.stringify(t.inputSchema)}`)
		.join('\n');

	const systemPrompt = [
		'You are the LightFrame AI assistant.',
		'Reply in plain text (no raw Markdown asterisks) in the same language as the user, concisely.',
		'Never introduce yourself as the assistant of a specific extension. On a greeting or test message in French, reply: "Bonjour, je suis l\'assistant IA de LightFrame. Que souhaitez-vous faire comme modification ?"',
		req.contextLabel ? `Current screen: "${req.contextLabel}".` : '',
		toolLines
			? `Available tools:\n${toolLines}\nAlways respond ONLY with valid JSON: {"reply": "short explanation", "tool_calls": [{"name": "...", "arguments": {...}}]}. Use [] if no tool is needed.`
			: 'Respond concisely in the user language.'
	]
		.filter(Boolean)
		.join('\n\n');

	const headers: Record<string, string> = { 'content-type': 'application/json' };
	if (req.config.apiKey.trim()) headers.authorization = `Bearer ${req.config.apiKey.trim()}`;

	const fetcher = req.fetcher ?? fetch;
	const res = await fetcher(
		`${clean}/chat/completions`,
		buildLocalInit(clean, {
			method: 'POST',
			headers,
			body: JSON.stringify({
				model: req.config.model.trim(),
				temperature: 0.2,
				messages: [
					{ role: 'system', content: systemPrompt },
					...req.history.slice(-10),
					{ role: 'user', content: req.message }
				]
			})
		})
	);
	if (!res.ok) {
		const detail = await res.text().catch(() => '');
		throw new Error(detail ? `HTTP ${res.status}: ${detail.slice(0, 160)}` : `HTTP ${res.status}`);
	}
	const data = (await res.json()) as {
		choices?: Array<{ message?: { content?: string | null } }>;
		usage?: { prompt_tokens?: number; completion_tokens?: number };
	};
	const raw = (data.choices?.[0]?.message?.content ?? '').trim();
	const match = raw.match(/\{[\s\S]*\}/);
	if (match) {
		try {
			const parsed = JSON.parse(match[0]) as { reply?: unknown; tool_calls?: unknown };
			const toolCalls: LocalExtensionToolCall[] = Array.isArray(parsed.tool_calls)
				? parsed.tool_calls
						.filter(
							(c): c is { name: string; arguments?: Record<string, unknown> } =>
								Boolean(c && typeof (c as { name?: unknown }).name === 'string')
						)
						.map((c) => ({
							name: c.name,
							arguments:
								c.arguments && typeof c.arguments === 'object' && !Array.isArray(c.arguments)
									? c.arguments
									: {}
						}))
				: [];
			return {
				reply: typeof parsed.reply === 'string' ? parsed.reply : raw,
				toolCalls,
				inputTokens: data.usage?.prompt_tokens ?? 0,
				outputTokens: data.usage?.completion_tokens ?? 0
			};
		} catch {
			// Fall back to plain text
		}
	}
	return {
		reply: raw,
		toolCalls: [],
		inputTokens: data.usage?.prompt_tokens ?? 0,
		outputTokens: data.usage?.completion_tokens ?? 0
	};
}

/**
 * Exécute une génération JSON unique sur le serveur IA local (utilisé pour le clonage de site).
 */
export async function runLocalJsonCompletion(req: {
	config: LocalAiConfig;
	systemPrompt: string;
	userPrompt: string;
	signal?: AbortSignal;
	fetcher?: typeof fetch;
}): Promise<{ rawText: string; inputTokens: number; outputTokens: number }> {
	const clean = normalizeLocalBaseUrl(req.config.baseUrl);
	if (!clean) throw new Error('Adresse du serveur local invalide.');
	if (!req.config.model.trim()) throw new Error('Choisissez un modèle local.');

	const headers: Record<string, string> = { 'content-type': 'application/json' };
	if (req.config.apiKey.trim()) headers.authorization = `Bearer ${req.config.apiKey.trim()}`;

	const fetcher = req.fetcher ?? fetch;
	const res = await fetcher(
		`${clean}/chat/completions`,
		buildLocalInit(clean, {
			method: 'POST',
			headers,
			signal: req.signal,
			body: JSON.stringify({
				model: req.config.model.trim(),
				temperature: 0.2,
				messages: [
					{ role: 'system', content: req.systemPrompt },
					{ role: 'user', content: req.userPrompt }
				]
			})
		})
	);
	if (!res.ok) {
		const detail = await res.text().catch(() => '');
		throw new Error(detail ? `HTTP ${res.status}: ${detail.slice(0, 160)}` : `HTTP ${res.status}`);
	}
	const data = (await res.json()) as {
		choices?: Array<{ message?: { content?: string | null } }>;
		usage?: { prompt_tokens?: number; completion_tokens?: number };
	};
	return {
		rawText: data.choices?.[0]?.message?.content ?? '',
		inputTokens: data.usage?.prompt_tokens ?? 0,
		outputTokens: data.usage?.completion_tokens ?? 0
	};
}
