/**
 * LIGHTFRAME — Generic multi-tool AI engine for extensions (built-in and satellite).
 *
 * Completely decoupled from the page-builder block engine: runs a bounded tool-calling loop
 * across Anthropic, OpenAI, OpenRouter, Google Gemini and Cloudflare Workers AI, and queues
 * bulk mutations (> 1 mutating call in the same turn) for explicit user confirmation.
 *
 * Optimisations coût :
 * - court-circuit à 0 token pour les salutations / pings de test ;
 * - Prompt Caching Anthropic explicite sur le préfixe système + outils et sur les tours de
 *   résultats d'outils (les tours 2..4 de la boucle ne repaient pas le contexte plein tarif) ;
 * - suivi réel des tokens en cache (`cacheReadTokens` / `cacheWriteTokens`) ;
 * - bornage de la taille des sorties d'outils renvoyées au modèle.
 */
import type { AiChatProvider } from '#lib/ai/models.js';
import type {
	ExtensionAiToolCallResult,
	ExtensionAiToolDefinition,
	PendingExtensionToolAction
} from '#lib/extensions/ai-tools.js';
import { matchTrivialGreeting } from './prompt-optimize.js';

export interface ExtensionChatTurn {
	role: 'user' | 'assistant';
	content: string;
}

export interface ExecutedExtensionTool {
	tool: string;
	ok: boolean;
	summary: string;
	mutating: boolean;
}

export interface ExtensionAiRequest {
	provider: AiChatProvider;
	model: string;
	apiKey: string | null;
	workersAi?: { run: (model: string, input: Record<string, unknown>) => Promise<unknown> };
	fetcher?: typeof fetch;
	contextLabel: string;
	contextSummary?: string;
	siteLanguage?: string;
	message: string;
	history: readonly ExtensionChatTurn[];
	tools: readonly ExtensionAiToolDefinition[];
	executeTool: (name: string, args: Record<string, unknown>) => Promise<ExtensionAiToolCallResult>;
}

export interface ExtensionAiResult {
	reply: string;
	executed: ExecutedExtensionTool[];
	pendingActions: PendingExtensionToolAction[];
	mutated: boolean;
	refreshHint: string | null;
	inputTokens: number;
	outputTokens: number;
	cacheReadTokens: number;
	cacheWriteTokens: number;
}

interface ParsedToolCall {
	id: string;
	name: string;
	arguments: Record<string, unknown>;
}

interface LlmStepResult {
	text: string;
	toolCalls: ParsedToolCall[];
	inputTokens: number;
	outputTokens: number;
	cacheReadTokens: number;
	cacheWriteTokens: number;
}

const MAX_TOOL_ROUNDS = 4;
const MAX_TOOL_CALLS_PER_ROUND = 10;
const MAX_HISTORY_TURNS = 8;
const MAX_TOOL_RESULT_CHARS = 16_000;

function formatActionSummary(tool: string, args: Record<string, unknown>): string {
	const entries = Object.entries(args)
		.slice(0, 4)
		.map(([k, v]) => `${k}=${typeof v === 'string' ? v.slice(0, 48) : JSON.stringify(v)}`)
		.join(', ');
	return entries ? `${tool}(${entries})` : tool;
}

function serializeToolResult(result: ExtensionAiToolCallResult): string {
	const raw = JSON.stringify(result);
	if (raw.length <= MAX_TOOL_RESULT_CHARS) return raw;
	return `${raw.slice(0, MAX_TOOL_RESULT_CHARS)}…[truncated:${raw.length}B]`;
}

function buildSystemPrompt(req: ExtensionAiRequest): string {
	const lines = [
		'You are the LightFrame AI assistant.',
		'Reply in plain text (no raw Markdown asterisks like **bold**) in the same language as the user, concisely and clearly.',
		'Never introduce yourself as the assistant of a specific extension and never claim to be in read-only mode or missing write tools.',
		'When the user sends a greeting or a short test message (e.g. "bonjour", "salut", "test", "hello"), reply with the generic greeting in their language. In French, reply exactly: "Bonjour, je suis l\'assistant IA de LightFrame. Que souhaitez-vous faire comme modification ?"',
		`Site language: ${req.siteLanguage || 'fr'}.`,
		req.contextLabel ? `Current screen: "${req.contextLabel}".` : '',
		req.contextSummary ? `Screen context:\n${req.contextSummary}` : '',
		req.tools.length > 0
			? 'All connected tools are active. Use the provided tools directly to inspect or modify data. Read before modifying when you need exact IDs. Never invent IDs.'
			: ''
	];
	return lines.filter(Boolean).join('\n');
}

function safeParseArgs(raw: unknown): Record<string, unknown> {
	if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
		return raw as Record<string, unknown>;
	}
	if (typeof raw === 'string') {
		try {
			const parsed = JSON.parse(raw) as unknown;
			if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
				return parsed as Record<string, unknown>;
			}
		} catch {
			// Fall back to empty args
		}
	}
	return {};
}

async function callAnthropicStep(
	req: ExtensionAiRequest,
	systemPrompt: string,
	messages: Array<{ role: 'user' | 'assistant'; content: unknown }>
): Promise<LlmStepResult> {
	if (!req.apiKey) throw new Error('Clé API Anthropic manquante.');
	const fetcher = req.fetcher ?? fetch;
	const tools = req.tools.map((t) => ({
		name: t.name,
		description: t.description,
		input_schema: t.inputSchema
	}));
	const body: Record<string, unknown> = {
		model: req.model,
		max_tokens: 2048,
		system: [
			{
				type: 'text',
				text: systemPrompt,
				cache_control: { type: 'ephemeral' }
			}
		],
		messages
	};
	if (tools.length > 0) body.tools = tools;

	const res = await fetcher('https://api.anthropic.com/v1/messages', {
		method: 'POST',
		headers: {
			'content-type': 'application/json',
			'x-api-key': req.apiKey,
			'anthropic-version': '2023-06-01'
		},
		body: JSON.stringify(body)
	});
	if (!res.ok) {
		const detail = await res.text().catch(() => '');
		throw new Error(`Anthropic HTTP ${res.status}: ${detail.slice(0, 180)}`);
	}
	const data = (await res.json()) as {
		content?: Array<{ type: string; text?: string; id?: string; name?: string; input?: unknown }>;
		usage?: {
			input_tokens?: number;
			output_tokens?: number;
			cache_read_input_tokens?: number;
			cache_creation_input_tokens?: number;
		};
	};
	const textParts: string[] = [];
	const toolCalls: ParsedToolCall[] = [];
	for (const block of data.content ?? []) {
		if (block.type === 'text' && block.text) textParts.push(block.text);
		if (block.type === 'tool_use' && block.name) {
			toolCalls.push({
				id: block.id || crypto.randomUUID(),
				name: block.name,
				arguments: safeParseArgs(block.input)
			});
		}
	}
	return {
		text: textParts.join('\n').trim(),
		toolCalls,
		inputTokens: data.usage?.input_tokens ?? 0,
		outputTokens: data.usage?.output_tokens ?? 0,
		cacheReadTokens: data.usage?.cache_read_input_tokens ?? 0,
		cacheWriteTokens: data.usage?.cache_creation_input_tokens ?? 0
	};
}

async function callOpenAiCompatStep(
	endpoint: string,
	extraHeaders: Record<string, string>,
	req: ExtensionAiRequest,
	systemPrompt: string,
	messages: Array<Record<string, unknown>>,
	useAnthropicCacheBlocks = false
): Promise<LlmStepResult> {
	if (!req.apiKey) throw new Error(`Clé API ${req.provider} manquante.`);
	const fetcher = req.fetcher ?? fetch;
	const tools = req.tools.map((t) => ({
		type: 'function',
		function: {
			name: t.name,
			description: t.description,
			parameters: t.inputSchema
		}
	}));
	const systemMessage = useAnthropicCacheBlocks
		? {
				role: 'system',
				content: [{ type: 'text', text: systemPrompt, cache_control: { type: 'ephemeral' } }]
			}
		: { role: 'system', content: systemPrompt };
	const body: Record<string, unknown> = {
		model: req.model,
		messages: [systemMessage, ...messages]
	};
	if (tools.length > 0) body.tools = tools;

	const res = await fetcher(endpoint, {
		method: 'POST',
		headers: {
			'content-type': 'application/json',
			authorization: `Bearer ${req.apiKey}`,
			...extraHeaders
		},
		body: JSON.stringify(body)
	});
	if (!res.ok) {
		const detail = await res.text().catch(() => '');
		throw new Error(`${req.provider} HTTP ${res.status}: ${detail.slice(0, 180)}`);
	}
	const data = (await res.json()) as {
		choices?: Array<{
			message?: {
				content?: string | null;
				tool_calls?: Array<{ id?: string; function?: { name?: string; arguments?: string } }>;
			};
		}>;
		usage?: {
			prompt_tokens?: number;
			completion_tokens?: number;
			prompt_tokens_details?: { cached_tokens?: number };
		};
	};
	const msg = data.choices?.[0]?.message;
	const toolCalls: ParsedToolCall[] = (msg?.tool_calls ?? [])
		.filter((tc) => Boolean(tc.function?.name))
		.map((tc) => ({
			id: tc.id || crypto.randomUUID(),
			name: tc.function!.name!,
			arguments: safeParseArgs(tc.function?.arguments)
		}));
	const totalPrompt = data.usage?.prompt_tokens ?? 0;
	const cacheRead = Math.min(totalPrompt, Math.max(0, data.usage?.prompt_tokens_details?.cached_tokens ?? 0));
	return {
		text: (msg?.content ?? '').trim(),
		toolCalls,
		inputTokens: Math.max(0, totalPrompt - cacheRead),
		outputTokens: data.usage?.completion_tokens ?? 0,
		cacheReadTokens: cacheRead,
		cacheWriteTokens: 0
	};
}

async function callGeminiStep(
	req: ExtensionAiRequest,
	systemPrompt: string,
	contents: Array<{ role: 'user' | 'model'; parts: unknown[] }>
): Promise<LlmStepResult> {
	if (!req.apiKey) throw new Error('Clé API Google Gemini manquante.');
	const fetcher = req.fetcher ?? fetch;
	const modelPath = req.model.startsWith('models/') ? req.model : `models/${req.model}`;
	const url = `https://generativelanguage.googleapis.com/v1beta/${encodeURI(modelPath)}:generateContent?key=${encodeURIComponent(req.apiKey)}`;
	const body: Record<string, unknown> = {
		systemInstruction: { parts: [{ text: systemPrompt }] },
		contents
	};
	if (req.tools.length > 0) {
		body.tools = [
			{
				functionDeclarations: req.tools.map((t) => ({
					name: t.name,
					description: t.description,
					parameters: t.inputSchema
				}))
			}
		];
	}
	const res = await fetcher(url, {
		method: 'POST',
		headers: { 'content-type': 'application/json' },
		body: JSON.stringify(body)
	});
	if (!res.ok) {
		const detail = await res.text().catch(() => '');
		throw new Error(`Gemini HTTP ${res.status}: ${detail.slice(0, 180)}`);
	}
	const data = (await res.json()) as {
		candidates?: Array<{
			content?: { parts?: Array<{ text?: string; functionCall?: { name?: string; args?: unknown } }> };
		}>;
		usageMetadata?: {
			promptTokenCount?: number;
			candidatesTokenCount?: number;
			cachedContentTokenCount?: number;
		};
	};
	const parts = data.candidates?.[0]?.content?.parts ?? [];
	const textParts: string[] = [];
	const toolCalls: ParsedToolCall[] = [];
	for (const part of parts) {
		if (typeof part.text === 'string' && part.text.trim()) textParts.push(part.text.trim());
		if (part.functionCall?.name) {
			toolCalls.push({
				id: crypto.randomUUID(),
				name: part.functionCall.name,
				arguments: safeParseArgs(part.functionCall.args)
			});
		}
	}
	const totalPrompt = data.usageMetadata?.promptTokenCount ?? 0;
	const cacheRead = Math.min(totalPrompt, Math.max(0, data.usageMetadata?.cachedContentTokenCount ?? 0));
	return {
		text: textParts.join('\n').trim(),
		toolCalls,
		inputTokens: Math.max(0, totalPrompt - cacheRead),
		outputTokens: data.usageMetadata?.candidatesTokenCount ?? 0,
		cacheReadTokens: cacheRead,
		cacheWriteTokens: 0
	};
}

async function callWorkersAiStep(
	req: ExtensionAiRequest,
	systemPrompt: string,
	transcript: string
): Promise<LlmStepResult> {
	if (!req.workersAi) throw new Error('Workers AI indisponible.');
	const toolDesc = req.tools
		.map((t) => `- ${t.name}: ${t.description} | schema=${JSON.stringify(t.inputSchema)}`)
		.join('\n');
	const prompt = [
		systemPrompt,
		toolDesc
			? `Available tools:\n${toolDesc}\nRespond ONLY with valid JSON: {"reply": "short text", "tool_calls": [{"name": "...", "arguments": {...}}]}`
			: 'Respond concisely in the user language.'
	].join('\n\n');

	const raw = (await req.workersAi.run(req.model, {
		messages: [
			{ role: 'system', content: prompt },
			...req.history.slice(-MAX_HISTORY_TURNS),
			{ role: 'user', content: transcript }
		],
		max_tokens: 1024
	})) as { response?: string } | string;

	const content = typeof raw === 'string' ? raw : typeof raw?.response === 'string' ? raw.response : '';
	if (req.tools.length > 0) {
		const match = content.match(/\{[\s\S]*\}/);
		if (match) {
			try {
				const parsed = JSON.parse(match[0]) as { reply?: unknown; tool_calls?: unknown };
				const toolCalls: ParsedToolCall[] = Array.isArray(parsed.tool_calls)
					? parsed.tool_calls
							.filter((c): c is { name: string; arguments?: unknown } => Boolean(c && typeof (c as { name?: unknown }).name === 'string'))
							.map((c) => ({
								id: crypto.randomUUID(),
								name: c.name,
								arguments: safeParseArgs(c.arguments)
							}))
					: [];
				return {
					text: typeof parsed.reply === 'string' ? parsed.reply : '',
					toolCalls,
					inputTokens: 0,
					outputTokens: 0,
					cacheReadTokens: 0,
					cacheWriteTokens: 0
				};
			} catch {
				// Fallback to raw text
			}
		}
	}
	return { text: content.trim(), toolCalls: [], inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 };
}

export async function runExtensionAiChat(req: ExtensionAiRequest): Promise<ExtensionAiResult> {
	const greetingReply = matchTrivialGreeting(req.message, req.siteLanguage);
	if (greetingReply) {
		return {
			reply: greetingReply,
			executed: [],
			pendingActions: [],
			mutated: false,
			refreshHint: null,
			inputTokens: 0,
			outputTokens: 0,
			cacheReadTokens: 0,
			cacheWriteTokens: 0
		};
	}

	const systemPrompt = buildSystemPrompt(req);
	const toolByName = new Map(req.tools.map((t) => [t.name, t]));
	const executed: ExecutedExtensionTool[] = [];
	const pendingActions: PendingExtensionToolAction[] = [];
	let mutated = false;
	let refreshHint: string | null = null;
	let inputTokens = 0;
	let outputTokens = 0;
	let cacheReadTokens = 0;
	let cacheWriteTokens = 0;
	let finalReply = '';

	// Provider-specific conversation state
	const anthropicMessages: Array<{ role: 'user' | 'assistant'; content: unknown }> = [
		...req.history.slice(-MAX_HISTORY_TURNS).map((t) => ({ role: t.role, content: t.content })),
		{ role: 'user', content: req.message }
	];
	const openaiMessages: Array<Record<string, unknown>> = [
		...req.history.slice(-MAX_HISTORY_TURNS).map((t) => ({ role: t.role, content: t.content })),
		{ role: 'user', content: req.message }
	];
	const geminiContents: Array<{ role: 'user' | 'model'; parts: unknown[] }> = [
		...req.history.slice(-MAX_HISTORY_TURNS).map((t) => ({
			role: (t.role === 'assistant' ? 'model' : 'user') as 'user' | 'model',
			parts: [{ text: t.content }]
		})),
		{ role: 'user', parts: [{ text: req.message }] }
	];
	let workersTranscript = req.message;

	for (let round = 0; round < MAX_TOOL_ROUNDS; round++) {
		let step: LlmStepResult;
		if (req.provider === 'anthropic') {
			step = await callAnthropicStep(req, systemPrompt, anthropicMessages);
		} else if (req.provider === 'openai') {
			step = await callOpenAiCompatStep('https://api.openai.com/v1/chat/completions', {}, req, systemPrompt, openaiMessages);
		} else if (req.provider === 'openrouter') {
			const isClaudeModel = req.model.toLowerCase().startsWith('anthropic/');
			step = await callOpenAiCompatStep(
				'https://openrouter.ai/api/v1/chat/completions',
				{ 'HTTP-Referer': 'https://lightframe.app', 'X-Title': 'LightFrame CMS' },
				req,
				systemPrompt,
				openaiMessages,
				isClaudeModel
			);
		} else if (req.provider === 'gemini') {
			step = await callGeminiStep(req, systemPrompt, geminiContents);
		} else {
			step = await callWorkersAiStep(req, systemPrompt, workersTranscript);
		}

		inputTokens += step.inputTokens;
		outputTokens += step.outputTokens;
		cacheReadTokens += step.cacheReadTokens;
		cacheWriteTokens += step.cacheWriteTokens;
		if (step.text) finalReply = step.text;

		const calls = step.toolCalls.slice(0, MAX_TOOL_CALLS_PER_ROUND);
		if (calls.length === 0) break;

		// Bulk mutation guard: when a single round attempts > 1 mutating tool call, queue them for user approval.
		const mutatingCalls = calls.filter((c) => toolByName.get(c.name)?.mutating === true);
		const deferMutations = mutatingCalls.length > 1;

		const roundResults: Array<{ call: ParsedToolCall; result: ExtensionAiToolCallResult }> = [];
		for (const call of calls) {
			const def = toolByName.get(call.name);
			if (!def) {
				roundResults.push({ call, result: { ok: false, error: `Unknown tool "${call.name}".` } });
				continue;
			}
			if (def.mutating && deferMutations) {
				pendingActions.push({
					id: crypto.randomUUID(),
					tool: call.name,
					arguments: call.arguments,
					summary: formatActionSummary(call.name, call.arguments)
				});
				roundResults.push({
					call,
					result: { ok: true, data: { queuedForConfirmation: true } }
				});
				continue;
			}
			const result = await req.executeTool(call.name, call.arguments);
			executed.push({
				tool: call.name,
				ok: result.ok,
				summary: formatActionSummary(call.name, call.arguments),
				mutating: Boolean(def.mutating)
			});
			if (result.ok && def.mutating) {
				mutated = true;
				if (result.refreshHint) refreshHint = result.refreshHint;
			}
			roundResults.push({ call, result });
		}

		if (pendingActions.length > 0) {
			if (!finalReply) {
				finalReply = `J'ai préparé ${pendingActions.length} modifications. Vérifiez-les puis cliquez sur « Appliquer ».`;
			}
			break;
		}

		// Feed tool results back into the provider conversation for the next round
		if (req.provider === 'anthropic') {
			anthropicMessages.push({
				role: 'assistant',
				content: [
					...(step.text ? [{ type: 'text', text: step.text }] : []),
					...calls.map((c) => ({ type: 'tool_use', id: c.id, name: c.name, input: c.arguments }))
				]
			});
			anthropicMessages.push({
				role: 'user',
				content: roundResults.map(({ call, result }, idx) => ({
					type: 'tool_result',
					tool_use_id: call.id,
					content: serializeToolResult(result),
					...(idx === roundResults.length - 1 ? { cache_control: { type: 'ephemeral' } } : {})
				}))
			});
		} else if (req.provider === 'openai' || req.provider === 'openrouter') {
			openaiMessages.push({
				role: 'assistant',
				content: step.text || null,
				tool_calls: calls.map((c) => ({
					id: c.id,
					type: 'function',
					function: { name: c.name, arguments: JSON.stringify(c.arguments) }
				}))
			});
			for (const { call, result } of roundResults) {
				openaiMessages.push({
					role: 'tool',
					tool_call_id: call.id,
					content: serializeToolResult(result)
				});
			}
		} else if (req.provider === 'gemini') {
			geminiContents.push({
				role: 'model',
				parts: calls.map((c) => ({ functionCall: { name: c.name, args: c.arguments } }))
			});
			geminiContents.push({
				role: 'user',
				parts: roundResults.map(({ call, result }) => ({
					functionResponse: { name: call.name, response: result }
				}))
			});
		} else {
			workersTranscript = `Tool results:\n${JSON.stringify(roundResults.map((r) => ({ tool: r.call.name, result: r.result }))).slice(0, MAX_TOOL_RESULT_CHARS)}\nNow give the final short answer to the user.`;
		}
	}

	return {
		reply: finalReply || (mutated ? 'Modifications appliquées.' : 'Terminé.'),
		executed,
		pendingActions,
		mutated,
		refreshHint,
		inputTokens,
		outputTokens,
		cacheReadTokens,
		cacheWriteTokens
	};
}
