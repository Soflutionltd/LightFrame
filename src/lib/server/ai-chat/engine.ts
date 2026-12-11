/**
 * LIGHTFRAME — Moteur d'exécution du chat IA du constructeur.
 *
 * Réutilise la même grammaire d'édition que MCP (`planPageEdits`, `applyEdits`, `unsafeBlockValue`),
 * compacte l'arbre de blocs et le catalogue de widgets, court-circuite les salutations à 0 token,
 * active le Prompt Caching (Anthropic explicite, OpenAI/Gemini préfixe stable) et suit la
 * consommation réelle (entrée non cachée, lecture cache, écriture cache, sortie).
 */

import * as z from 'zod';
import { applyEdits } from '#lib/collab/ops.js';
import { isComponentAvailable, type ExtensionId } from '#lib/extensions/index.js';
import { UNSAFE_BLOCKS, unsafeBlockValue } from '#lib/server/mcp/block-safety.js';
import { MAX_PAGE_EDITS, pageEditSchema, planPageEdits, type PageEdit } from '#lib/server/mcp/page-edits.js';
import { ENGINE_BOUNDARY_RULE } from '#lib/ai/engine-boundary.js';
import type { Block } from '#lib/types/widget.js';
import type { AiChatProvider } from '#lib/ai/models.js';
import {
	buildCompactWidgetCatalog,
	compactBlocksForPrompt,
	matchTrivialGreeting
} from './prompt-optimize.js';

export interface ChatTurn {
	role: 'user' | 'assistant';
	content: string;
}

export interface BuilderChatRequest {
	provider: AiChatProvider;
	model: string;
	apiKey: string | null;
	workersAi?: { run: (model: string, input: Record<string, unknown>) => Promise<unknown> };
	fetcher?: typeof fetch;
	message: string;
	history: readonly ChatTurn[];
	blocks: Block[];
	selectedBlockId?: string | null;
	pageTitle?: string;
	pageSlug?: string;
	siteLanguage?: string;
	siteBrief?: string;
	extensions: readonly ExtensionId[];
}

export interface BuilderChatResult {
	reply: string;
	blocks: Block[];
	touchedBlockId: string | null;
	editsCount: number;
	/** Tokens d'entrée facturés au tarif standard (hors cache). */
	inputTokens: number;
	outputTokens: number;
	/** Tokens d'entrée servis depuis le cache du fournisseur (-90 % à -95 %). */
	cacheReadTokens: number;
	/** Tokens écrits dans le cache du fournisseur (Anthropic 1,25×). */
	cacheWriteTokens: number;
}

interface RawProviderReply {
	text: string;
	edits: unknown[] | null;
	inputTokens: number;
	outputTokens: number;
	cacheReadTokens: number;
	cacheWriteTokens: number;
}

interface PreparedPrompt {
	/** Préfixe strictement stable d'un tour à l'autre : maximise les hits de cache. */
	staticPrefix: string;
	/** État compacté de la page courante (sans valeurs par défaut ni blobs base64). */
	pageContext: string;
	/** Message utilisateur enrichi du bloc sélectionné (évite d'invalider le cache système). */
	userContent: string;
}

const MAX_HISTORY_TURNS = 8;
const editsArraySchema = z.array(pageEditSchema).max(MAX_PAGE_EDITS);

const APPLY_EDITS_INPUT_SCHEMA = {
	type: 'object',
	properties: {
		summary: {
			type: 'string',
			description: 'Short explanation in the user language of the changes applied.'
		},
		edits: {
			type: 'array',
			maxItems: MAX_PAGE_EDITS,
			description: 'Ordered list of atomic block operations to apply to the current page.',
			items: {
				type: 'object',
				properties: {
					op: { type: 'string', enum: ['update', 'insert', 'move', 'remove'] },
					block_id: { type: 'string' },
					parent_id: { type: ['string', 'null'] },
					index: { type: 'integer' },
					props: { type: 'object' },
					styles: { type: 'object' },
					block: { type: 'object' }
				},
				required: ['op']
			}
		}
	},
	required: ['edits']
} as const;

function buildPreparedPrompt(input: BuilderChatRequest, useJsonMode: boolean): PreparedPrompt {
	const catalog = buildCompactWidgetCatalog(input.extensions);
	const compactBlocks = compactBlocksForPrompt(input.blocks, {
		selectedBlockId: input.selectedBlockId,
		userMessage: input.message
	});
	const pageJson = JSON.stringify(compactBlocks);

	const staticParts = [
		'You are the LightFrame AI page-builder assistant.',
		'Reply concisely in plain text (no raw Markdown asterisks) in the same language as the user.',
		`Site language: ${input.siteLanguage || 'fr'}.`,
		input.siteBrief ? `Site editorial brief:\n${input.siteBrief}` : '',
		`Available widgets:\n${catalog}`,
		[
			'Rules:',
			`- ${ENGINE_BOUNDARY_RULE} When refusing, return zero edits.`,
			'- Only use available widget names listed above. Never use javascript:, vbscript:, or data:text/html URLs.',
			'- Reference exact block_id values from the page tree when editing. Default/empty props and styles are omitted in the JSON below; keep untouched properties intact.',
			'- When inserting a block, omit id (or provide a unique one) and include { component, props, styles, children? }.',
			useJsonMode
				? '- Respond ONLY with valid JSON: {"reply":"short explanation","edits":[...]} where each op is {op:"update",block_id,props?,styles?} | {op:"insert",parent_id:null|string,index?,block:{component,props,styles,children?}} | {op:"move",block_id,parent_id:null|string,index} | {op:"remove",block_id}. Use "edits":[] if no edit is needed.'
				: '- Call `apply_page_edits` when editing the page. For questions or advice, reply directly without calling the tool.'
		].join('\n')
	];

	const pageParts = [
		input.pageTitle ? `Page: "${input.pageTitle}" (${input.pageSlug || '/'})` : '',
		`Blocks JSON:\n${pageJson}`
	];

	const userContent = input.selectedBlockId
		? `[Selected block: ${input.selectedBlockId}]\n${input.message}`
		: input.message;

	return {
		staticPrefix: staticParts.filter(Boolean).join('\n\n'),
		pageContext: pageParts.filter(Boolean).join('\n'),
		userContent
	};
}

async function callAnthropic(input: BuilderChatRequest, prompt: PreparedPrompt): Promise<RawProviderReply> {
	const fetcher = input.fetcher ?? fetch;
	const messages = [
		...input.history.slice(-MAX_HISTORY_TURNS).map((turn) => ({ role: turn.role, content: turn.content })),
		{ role: 'user' as const, content: prompt.userContent }
	];

	// Note: tool_choice MUST stay 'auto' (never forced) so Claude Opus 5.5 and Claude Fable 5.2
	// work with adaptive thinking without returning a 400 error.
	// Two ephemeral cache breakpoints:
	// 1) staticPrefix (+ tools): survives page edits across turns;
	// 2) pageContext: hits on follow-up turns when the page tree has not changed.
	const res = await fetcher('https://api.anthropic.com/v1/messages', {
		method: 'POST',
		headers: {
			'content-type': 'application/json',
			'x-api-key': input.apiKey ?? '',
			'anthropic-version': '2023-06-01'
		},
		body: JSON.stringify({
			model: input.model,
			max_tokens: 4096,
			system: [
				{
					type: 'text',
					text: prompt.staticPrefix,
					cache_control: { type: 'ephemeral' }
				},
				{
					type: 'text',
					text: prompt.pageContext,
					cache_control: { type: 'ephemeral' }
				}
			],
			messages,
			tools: [
				{
					name: 'apply_page_edits',
					description: 'Apply atomic block edits (update, insert, move, remove) to the current page in LightFrame.',
					input_schema: APPLY_EDITS_INPUT_SCHEMA
				}
			],
			tool_choice: { type: 'auto' }
		})
	});

	const payload = (await res.json().catch(() => ({}))) as {
		error?: { message?: string };
		content?: Array<{ type: string; text?: string; name?: string; input?: { summary?: string; edits?: unknown[] } }>;
		usage?: {
			input_tokens?: number;
			output_tokens?: number;
			cache_read_input_tokens?: number;
			cache_creation_input_tokens?: number;
		};
	};

	if (!res.ok) {
		throw new Error(`Anthropic (${res.status}) : ${payload.error?.message ?? 'requête refusée'}`);
	}

	const textParts: string[] = [];
	let edits: unknown[] | null = null;
	let toolSummary = '';

	for (const block of payload.content ?? []) {
		if (block.type === 'text' && block.text) {
			textParts.push(block.text.trim());
		} else if (block.type === 'tool_use' && block.name === 'apply_page_edits' && block.input) {
			if (Array.isArray(block.input.edits)) {
				edits = block.input.edits;
			}
			if (typeof block.input.summary === 'string' && block.input.summary.trim()) {
				toolSummary = block.input.summary.trim();
			}
		}
	}

	return {
		text: textParts.join('\n\n') || toolSummary,
		edits,
		inputTokens: payload.usage?.input_tokens ?? 0,
		outputTokens: payload.usage?.output_tokens ?? 0,
		cacheReadTokens: payload.usage?.cache_read_input_tokens ?? 0,
		cacheWriteTokens: payload.usage?.cache_creation_input_tokens ?? 0
	};
}

async function callOpenAICompatible(
	input: BuilderChatRequest,
	prompt: PreparedPrompt,
	endpoint: string,
	providerName: string,
	extraHeaders: Record<string, string> = {},
	useAnthropicCacheBlocks = false
): Promise<RawProviderReply> {
	const fetcher = input.fetcher ?? fetch;
	const systemMessage = useAnthropicCacheBlocks
		? {
				role: 'system' as const,
				content: [
					{ type: 'text', text: prompt.staticPrefix, cache_control: { type: 'ephemeral' } },
					{ type: 'text', text: prompt.pageContext, cache_control: { type: 'ephemeral' } }
				]
			}
		: {
				role: 'system' as const,
				content: `${prompt.staticPrefix}\n\n${prompt.pageContext}`
			};

	const messages = [
		systemMessage,
		...input.history.slice(-MAX_HISTORY_TURNS).map((turn) => ({ role: turn.role, content: turn.content })),
		{ role: 'user' as const, content: prompt.userContent }
	];

	const res = await fetcher(endpoint, {
		method: 'POST',
		headers: {
			'content-type': 'application/json',
			authorization: `Bearer ${input.apiKey ?? ''}`,
			...extraHeaders
		},
		body: JSON.stringify({
			model: input.model,
			messages,
			tools: [
				{
					type: 'function',
					function: {
						name: 'apply_page_edits',
						description: 'Apply atomic block edits (update, insert, move, remove) to the current page in LightFrame.',
						parameters: APPLY_EDITS_INPUT_SCHEMA
					}
				}
			],
			tool_choice: 'auto'
		})
	});

	const payload = (await res.json().catch(() => ({}))) as {
		error?: { message?: string };
		choices?: Array<{
			message?: {
				content?: string | null;
				tool_calls?: Array<{
					function?: { name?: string; arguments?: string };
				}>;
			};
		}>;
		usage?: {
			prompt_tokens?: number;
			completion_tokens?: number;
			prompt_tokens_details?: { cached_tokens?: number };
		};
	};

	if (!res.ok) {
		throw new Error(`${providerName} (${res.status}) : ${payload.error?.message ?? 'requête refusée'}`);
	}

	const message = payload.choices?.[0]?.message;
	let text = (message?.content ?? '').trim();
	let edits: unknown[] | null = null;

	for (const call of message?.tool_calls ?? []) {
		if (call.function?.name === 'apply_page_edits' && call.function.arguments) {
			const parsed = JSON.parse(call.function.arguments) as { summary?: string; edits?: unknown[] };
			if (Array.isArray(parsed.edits)) edits = parsed.edits;
			if (!text && typeof parsed.summary === 'string') text = parsed.summary.trim();
		}
	}

	const totalPrompt = payload.usage?.prompt_tokens ?? 0;
	const cacheRead = Math.min(totalPrompt, Math.max(0, payload.usage?.prompt_tokens_details?.cached_tokens ?? 0));

	return {
		text,
		edits,
		inputTokens: Math.max(0, totalPrompt - cacheRead),
		outputTokens: payload.usage?.completion_tokens ?? 0,
		cacheReadTokens: cacheRead,
		cacheWriteTokens: 0
	};
}

async function callOpenAI(input: BuilderChatRequest, prompt: PreparedPrompt): Promise<RawProviderReply> {
	return await callOpenAICompatible(input, prompt, 'https://api.openai.com/v1/chat/completions', 'OpenAI');
}

async function callOpenRouter(input: BuilderChatRequest, prompt: PreparedPrompt): Promise<RawProviderReply> {
	const isClaudeModel = input.model.toLowerCase().startsWith('anthropic/');
	return await callOpenAICompatible(
		input,
		prompt,
		'https://openrouter.ai/api/v1/chat/completions',
		'OpenRouter',
		{ 'X-Title': 'LightFrame' },
		isClaudeModel
	);
}

async function callGemini(input: BuilderChatRequest, prompt: PreparedPrompt): Promise<RawProviderReply> {
	const fetcher = input.fetcher ?? fetch;
	const modelPath = encodeURIComponent(input.model.replace(/^models\//, ''));
	const contents = [
		...input.history.slice(-MAX_HISTORY_TURNS).map((turn) => ({
			role: turn.role === 'assistant' ? 'model' : 'user',
			parts: [{ text: turn.content }]
		})),
		{ role: 'user', parts: [{ text: prompt.userContent }] }
	];

	const res = await fetcher(`https://generativelanguage.googleapis.com/v1beta/models/${modelPath}:generateContent`, {
		method: 'POST',
		headers: {
			'content-type': 'application/json',
			'x-goog-api-key': input.apiKey ?? ''
		},
		body: JSON.stringify({
			systemInstruction: {
				parts: [{ text: prompt.staticPrefix }, { text: prompt.pageContext }]
			},
			contents,
			tools: [
				{
					functionDeclarations: [
						{
							name: 'apply_page_edits',
							description: 'Apply atomic block edits (update, insert, move, remove) to the current page in LightFrame.',
							parameters: {
								type: 'OBJECT',
								properties: {
									summary: { type: 'STRING' },
									edits: {
										type: 'ARRAY',
										items: {
											type: 'OBJECT',
											properties: {
												op: { type: 'STRING' },
												block_id: { type: 'STRING' },
												parent_id: { type: 'STRING' },
												index: { type: 'INTEGER' },
												props: { type: 'OBJECT' },
												styles: { type: 'OBJECT' },
												block: { type: 'OBJECT' }
											},
											required: ['op']
										}
									}
								},
								required: ['edits']
							}
						}
					]
				}
			]
		})
	});

	const payload = (await res.json().catch(() => ({}))) as {
		error?: { message?: string };
		candidates?: Array<{
			content?: {
				parts?: Array<{
					text?: string;
					functionCall?: { name?: string; args?: { summary?: string; edits?: unknown[] } };
				}>;
			};
		}>;
		usageMetadata?: {
			promptTokenCount?: number;
			candidatesTokenCount?: number;
			cachedContentTokenCount?: number;
		};
	};

	if (!res.ok) {
		throw new Error(`Gemini (${res.status}) : ${payload.error?.message ?? 'requête refusée'}`);
	}

	const parts = payload.candidates?.[0]?.content?.parts ?? [];
	const textParts: string[] = [];
	let edits: unknown[] | null = null;
	let toolSummary = '';

	for (const part of parts) {
		if (typeof part.text === 'string' && part.text.trim()) {
			textParts.push(part.text.trim());
		} else if (part.functionCall?.name === 'apply_page_edits' && part.functionCall.args) {
			if (Array.isArray(part.functionCall.args.edits)) {
				edits = part.functionCall.args.edits;
			}
			if (typeof part.functionCall.args.summary === 'string' && part.functionCall.args.summary.trim()) {
				toolSummary = part.functionCall.args.summary.trim();
			}
		}
	}

	const totalPrompt = payload.usageMetadata?.promptTokenCount ?? 0;
	const cacheRead = Math.min(totalPrompt, Math.max(0, payload.usageMetadata?.cachedContentTokenCount ?? 0));

	return {
		text: textParts.join('\n\n') || toolSummary,
		edits,
		inputTokens: Math.max(0, totalPrompt - cacheRead),
		outputTokens: payload.usageMetadata?.candidatesTokenCount ?? 0,
		cacheReadTokens: cacheRead,
		cacheWriteTokens: 0
	};
}

function extractJsonObject(raw: string): Record<string, unknown> | null {
	const cleaned = raw
		.trim()
		.replace(/^```(?:json)?\s*/i, '')
		.replace(/\s*```$/i, '')
		.trim();
	const start = cleaned.indexOf('{');
	const end = cleaned.lastIndexOf('}');
	if (start === -1 || end <= start) return null;
	try {
		const parsed = JSON.parse(cleaned.slice(start, end + 1)) as unknown;
		return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
			? (parsed as Record<string, unknown>)
			: null;
	} catch {
		return null;
	}
}

async function callWorkersAi(input: BuilderChatRequest, prompt: PreparedPrompt): Promise<RawProviderReply> {
	if (!input.workersAi) {
		throw new Error('Workers AI indisponible sur cette instance.');
	}
	const messages = [
		{ role: 'system', content: `${prompt.staticPrefix}\n\n${prompt.pageContext}` },
		...input.history.slice(-MAX_HISTORY_TURNS).map((turn) => ({ role: turn.role, content: turn.content })),
		{ role: 'user', content: prompt.userContent }
	];
	const out = (await input.workersAi.run(input.model, { messages })) as { response?: string } | string;
	const rawText = typeof out === 'string' ? out : (out.response ?? '');
	const parsed = extractJsonObject(rawText);
	if (!parsed) {
		return { text: rawText.trim(), edits: null, inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 };
	}
	const reply = typeof parsed.reply === 'string' ? parsed.reply.trim() : '';
	const edits = Array.isArray(parsed.edits) ? parsed.edits : null;
	return { text: reply, edits, inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 };
}

export function validateAndApplyBuilderEdits(params: {
	blocks: Block[];
	edits: unknown[];
	extensions: readonly ExtensionId[];
	pageTitle?: string;
	pageSlug?: string;
}): { blocks: Block[]; touchedBlockId: string | null; editsCount: number } {
	if (!params.edits || params.edits.length === 0) {
		return { blocks: params.blocks, touchedBlockId: null, editsCount: 0 };
	}

	const parsedEdits = editsArraySchema.safeParse(params.edits);
	if (!parsedEdits.success) {
		throw new Error('Les modifications proposées par l’IA sont mal formées ; la page est restée intacte.');
	}

	const planned = planPageEdits(parsedEdits.data as PageEdit[], params.blocks);
	if ('error' in planned) {
		throw new Error(planned.error);
	}

	for (const component of planned.components) {
		if (!isComponentAvailable(component, params.extensions)) {
			throw new Error(`Le composant « ${component} » n’est pas disponible sur ce site.`);
		}
	}

	const nextDoc = applyEdits(
		{ blocks: params.blocks, title: params.pageTitle ?? '', slug: params.pageSlug ?? '/', seo: {}, is_homepage: false },
		planned.edits
	);

	if (unsafeBlockValue(nextDoc.blocks)) {
		throw new Error(UNSAFE_BLOCKS);
	}

	return {
		blocks: nextDoc.blocks,
		touchedBlockId: planned.touched,
		editsCount: parsedEdits.data.length
	};
}

export async function runBuilderChat(input: BuilderChatRequest): Promise<BuilderChatResult> {
	const greetingReply = matchTrivialGreeting(input.message, input.siteLanguage);
	if (greetingReply) {
		return {
			reply: greetingReply,
			blocks: input.blocks,
			touchedBlockId: null,
			editsCount: 0,
			inputTokens: 0,
			outputTokens: 0,
			cacheReadTokens: 0,
			cacheWriteTokens: 0
		};
	}

	const useJsonMode = input.provider === 'workers-ai';
	const prompt = buildPreparedPrompt(input, useJsonMode);

	const raw =
		input.provider === 'anthropic'
			? await callAnthropic(input, prompt)
			: input.provider === 'openai'
				? await callOpenAI(input, prompt)
				: input.provider === 'openrouter'
					? await callOpenRouter(input, prompt)
					: input.provider === 'gemini'
						? await callGemini(input, prompt)
						: await callWorkersAi(input, prompt);

	if (!raw.edits || raw.edits.length === 0) {
		return {
			reply: raw.text || 'Aucune modification appliquée.',
			blocks: input.blocks,
			touchedBlockId: null,
			editsCount: 0,
			inputTokens: raw.inputTokens,
			outputTokens: raw.outputTokens,
			cacheReadTokens: raw.cacheReadTokens,
			cacheWriteTokens: raw.cacheWriteTokens
		};
	}

	const applied = validateAndApplyBuilderEdits({
		blocks: input.blocks,
		edits: raw.edits,
		extensions: input.extensions,
		pageTitle: input.pageTitle,
		pageSlug: input.pageSlug
	});

	return {
		reply: raw.text || `${applied.editsCount} modification(s) appliquée(s).`,
		blocks: applied.blocks,
		touchedBlockId: applied.touchedBlockId,
		editsCount: applied.editsCount,
		inputTokens: raw.inputTokens,
		outputTokens: raw.outputTokens,
		cacheReadTokens: raw.cacheReadTokens,
		cacheWriteTokens: raw.cacheWriteTokens
	};
}
