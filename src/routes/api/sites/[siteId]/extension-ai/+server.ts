/**
 * LIGHTFRAME — API de la barre IA flottante pour les extensions (intégrées et satellites).
 * GET  /api/sites/:siteId/extension-ai?kind=builtin&extensionId=shop
 * GET  /api/sites/:siteId/extension-ai?kind=satellite&screenPath=/admin/catalogue
 * POST /api/sites/:siteId/extension-ai  -> { mode: 'chat' | 'confirm' | 'execute_local_tool', ... }
 */
import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { modelDisplayLabel, presetsForProvider } from '#lib/ai/models.js';
import { getServerD1, getServerDb } from '#lib/db/server.js';
import {
	callSatelliteAiTool,
	discoverSatelliteAiTools,
	fetchSatelliteAiTools,
	type ExtensionAiTool,
	type ExtensionAiToolCallResult,
	type ExtensionAiToolDefinition
} from '#lib/extensions/ai-tools.js';
import { getExtensionManifest, isExtensionId, type ExtensionId } from '#lib/extensions/index.js';
import { activeLinkedScreens, linkedScreenSlug, type LinkedScreen } from '#lib/extensions/linked-screens.js';
import { allExtensionAiTools } from '#lib/extensions/server.js';
import { m } from '#lib/paraglide/messages.js';
import { CMS_AI_TOOLS } from '#lib/server/ai-chat/cms-tools.js';
import { runExtensionAiChat, type ExtensionChatTurn } from '#lib/server/ai-chat/extension-engine.js';
import { resolveSiteAiRuntime } from '#lib/server/ai-chat/settings.js';
import { buildExtensionCodeAiTools } from '#lib/server/extensions/code-ai-tools.js';
import { getExtensionCodeRepo } from '#lib/server/extensions/code-repos.js';
import { getEnvString, getWorkersAiBinding } from '#lib/server/platform.js';
import { requireSiteAccess } from '#lib/server/site-access.js';
import { roleAtLeast, type SiteRole } from '#lib/utils/site-roles.js';
import { resolveSiteSettings } from '#lib/utils/site-settings.js';

const MAX_MESSAGE_LENGTH = 4000;

interface ResolvedExtensionScope {
	kind: 'builtin' | 'satellite';
	label: string;
	localTools: readonly ExtensionAiTool[];
	satelliteEndpointsByTool: ReadonlyMap<string, string>;
	definitions: ExtensionAiToolDefinition[];
	contextSummary: string;
}

function mergeToolCatalog(
	satelliteEntries: readonly { definition: ExtensionAiToolDefinition; endpoint: string }[],
	localTools: readonly ExtensionAiTool[]
): {
	definitions: ExtensionAiToolDefinition[];
	localTools: ExtensionAiTool[];
	satelliteEndpointsByTool: Map<string, string>;
} {
	const seen = new Set<string>();
	const definitions: ExtensionAiToolDefinition[] = [];
	const satelliteEndpointsByTool = new Map<string, string>();
	const keptLocalTools: ExtensionAiTool[] = [];

	for (const entry of satelliteEntries) {
		if (seen.has(entry.definition.name)) continue;
		seen.add(entry.definition.name);
		satelliteEndpointsByTool.set(entry.definition.name, entry.endpoint);
		definitions.push(entry.definition);
	}
	for (const tool of localTools) {
		if (seen.has(tool.definition.name)) continue;
		seen.add(tool.definition.name);
		keptLocalTools.push(tool);
		definitions.push(tool.definition);
	}
	return { definitions, localTools: keptLocalTools, satelliteEndpointsByTool };
}

async function resolveScope(params: {
	kind: string;
	extensionId?: string;
	screenPath?: string;
	siteId: string;
	role: SiteRole;
	siteExtensions: readonly ExtensionId[];
	linkedScreens: readonly LinkedScreen[];
	origin: string;
	cookieHeader: string | null;
	fetcher: typeof fetch;
}): Promise<ResolvedExtensionScope> {
	if (params.kind === 'builtin' && params.extensionId && isExtensionId(params.extensionId)) {
		const extTools = allExtensionAiTools(params.siteExtensions, params.extensionId);
		const manifest = getExtensionManifest(params.extensionId);
		const merged = mergeToolCatalog([], [...extTools, ...CMS_AI_TOOLS]);
		return {
			kind: 'builtin',
			label: manifest.name,
			localTools: merged.localTools,
			satelliteEndpointsByTool: merged.satelliteEndpointsByTool,
			definitions: merged.definitions,
			contextSummary: manifest.description
		};
	}

	if (params.kind === 'satellite' && params.screenPath) {
		const screen = activeLinkedScreens(params.linkedScreens).find((s) => s.path === params.screenPath);
		if (!screen) throw error(404, m.common_invalid_request());
		const discovered = await discoverSatelliteAiTools(
			params.origin,
			screen.path,
			screen.aiToolsEndpoint,
			params.cookieHeader,
			params.fetcher
		);
		const satelliteEntries: Array<{ definition: ExtensionAiToolDefinition; endpoint: string }> = [];
		const summaries: string[] = [];
		if (discovered.endpoint) {
			for (const def of discovered.tools) {
				satelliteEntries.push({ definition: def, endpoint: discovered.endpoint });
			}
		}
		if (discovered.contextSummary) summaries.push(discovered.contextSummary);

		const extraEndpoints = new Set<string>();
		for (const section of screen.sections ?? []) {
			if (section.aiToolsEndpoint && section.aiToolsEndpoint !== discovered.endpoint) {
				extraEndpoints.add(section.aiToolsEndpoint);
			}
		}
		for (const endpoint of extraEndpoints) {
			const extra = await fetchSatelliteAiTools(params.origin, endpoint, params.cookieHeader, params.fetcher);
			for (const def of extra.tools) {
				satelliteEntries.push({ definition: def, endpoint });
			}
			if (extra.contextSummary) summaries.push(extra.contextSummary);
		}

		const extTools = allExtensionAiTools(params.siteExtensions);
		let codeTools: ExtensionAiTool[] = [];
		if (roleAtLeast(params.role, 'admin')) {
			const d1 = getServerD1();
			if (d1) {
				const active = activeLinkedScreens(params.linkedScreens);
				const slug = linkedScreenSlug(screen, active);
				const extKey = screen.extensionId ?? slug;
				const repo = (await getExtensionCodeRepo(d1, params.siteId, extKey)) ?? (extKey !== slug ? await getExtensionCodeRepo(d1, params.siteId, slug) : null);
				if (repo) {
					codeTools = buildExtensionCodeAiTools(repo.extensionKey);
					summaries.push(
						`Extension source code repository connected (${repo.repoFullName}, allowed paths: ${repo.allowedPaths.join(', ')}). Use extension_code_* tools to inspect and propose draft code patches on ai-draft/* branches.`
					);
				}
			}
		}
		const merged = mergeToolCatalog(satelliteEntries, [...codeTools, ...extTools, ...CMS_AI_TOOLS]);
		return {
			kind: 'satellite',
			label: screen.label,
			localTools: merged.localTools,
			satelliteEndpointsByTool: merged.satelliteEndpointsByTool,
			definitions: merged.definitions,
			contextSummary: summaries.join('\n').slice(0, 2000)
		};
	}

	throw error(400, m.common_invalid_request());
}

async function executeScopedTool(
	scope: ResolvedExtensionScope,
	name: string,
	args: Record<string, unknown>,
	ctx: {
		siteId: string;
		userId: string;
		role: SiteRole;
		origin: string;
		cookieHeader: string | null;
		fetcher: typeof fetch;
	}
): Promise<ExtensionAiToolCallResult> {
	const satelliteEndpoint = scope.satelliteEndpointsByTool.get(name);
	if (satelliteEndpoint) {
		return callSatelliteAiTool(ctx.origin, satelliteEndpoint, name, args, ctx.cookieHeader, ctx.fetcher);
	}

	const tool = scope.localTools.find((t) => t.definition.name === name);
	if (!tool) return { ok: false, error: `Unknown tool "${name}".` };
	const d1 = getServerD1();
	if (!d1) return { ok: false, error: m.common_db_unavailable() };
	return tool.execute(args, {
		db: getServerDb(),
		d1,
		siteId: ctx.siteId,
		userId: ctx.userId,
		role: ctx.role,
		origin: ctx.origin
	});
}

export const GET: RequestHandler = async ({ params, url, locals, request, fetch: svelteFetch }) => {
	const { site, role } = await requireSiteAccess({ locals }, params.siteId, 'author');
	const kind = url.searchParams.get('kind') ?? '';
	const extensionId = url.searchParams.get('extensionId') ?? undefined;
	const screenPath = url.searchParams.get('screenPath') ?? undefined;

	const scope = await resolveScope({
		kind,
		extensionId,
		screenPath,
		siteId: params.siteId,
		role,
		siteExtensions: site.extensions,
		linkedScreens: site.linked_screens,
		origin: url.origin,
		cookieHeader: request.headers.get('cookie'),
		fetcher: svelteFetch
	});

	const db = getServerD1();
	const workersAi = getWorkersAiBinding();
	const runtime = db
		? await resolveSiteAiRuntime(db, params.siteId, {
				instanceSecret: getEnvString('BETTER_AUTH_SECRET') || undefined,
				envOpenAiKey: getEnvString('OPENAI_API_KEY') || undefined,
				hasWorkersAi: Boolean(workersAi),
				workersAiModel: getEnvString('AI_MODEL') || undefined
			})
		: null;

	return json({
		contextLabel: scope.label,
		kind: scope.kind,
		hasAiToolsEndpoint: scope.definitions.length > 0,
		tools: scope.definitions,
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
				}
	});
};

export const POST: RequestHandler = async ({ params, request, url, locals, fetch: svelteFetch }) => {
	const { userId, site, role } = await requireSiteAccess({ locals }, params.siteId, 'author');
	const db = getServerD1();
	if (!db) throw error(503, m.aichat_err_unavailable());

	const body = (await request.json().catch(() => null)) as {
		mode?: unknown;
		kind?: unknown;
		extensionId?: unknown;
		screenPath?: unknown;
		message?: unknown;
		history?: unknown;
		modelOverride?: unknown;
		actions?: unknown;
		tool?: unknown;
		arguments?: unknown;
	} | null;
	if (!body) throw error(400, m.common_invalid_request());

	const scope = await resolveScope({
		kind: typeof body.kind === 'string' ? body.kind : '',
		extensionId: typeof body.extensionId === 'string' ? body.extensionId : undefined,
		screenPath: typeof body.screenPath === 'string' ? body.screenPath : undefined,
		siteId: params.siteId,
		role,
		siteExtensions: site.extensions,
		linkedScreens: site.linked_screens,
		origin: url.origin,
		cookieHeader: request.headers.get('cookie'),
		fetcher: svelteFetch
	});

	const execCtx = {
		siteId: params.siteId,
		userId,
		role,
		origin: url.origin,
		cookieHeader: request.headers.get('cookie'),
		fetcher: svelteFetch
	};

	// Mode 1: confirm queued bulk actions
	if (body.mode === 'confirm') {
		const rawActions = Array.isArray(body.actions) ? body.actions.slice(0, 12) : [];
		const executed: Array<{ tool: string; ok: boolean; error?: string }> = [];
		let mutated = false;
		let refreshHint: string | null = null;
		for (const item of rawActions) {
			if (!item || typeof item !== 'object') continue;
			const action = item as { tool?: unknown; arguments?: unknown };
			if (typeof action.tool !== 'string') continue;
			const args =
				action.arguments && typeof action.arguments === 'object' && !Array.isArray(action.arguments)
					? (action.arguments as Record<string, unknown>)
					: {};
			const res = await executeScopedTool(scope, action.tool, args, execCtx);
			executed.push({ tool: action.tool, ok: res.ok, error: res.error });
			if (res.ok) {
				mutated = true;
				if (res.refreshHint) refreshHint = res.refreshHint;
			}
		}
		return json({ ok: true, executed, mutated, refreshHint });
	}

	// Mode 2: execute a single tool call requested by a local browser-side AI (oMLX / Ollama)
	if (body.mode === 'execute_local_tool') {
		if (typeof body.tool !== 'string') throw error(400, m.common_invalid_request());
		const args =
			body.arguments && typeof body.arguments === 'object' && !Array.isArray(body.arguments)
				? (body.arguments as Record<string, unknown>)
				: {};
		const res = await executeScopedTool(scope, body.tool, args, execCtx);
		return json(res);
	}

	// Mode 3: standard server-side chat turn
	const message = typeof body.message === 'string' ? body.message.trim() : '';
	if (!message || message.length > MAX_MESSAGE_LENGTH) {
		throw error(400, m.common_invalid_request());
	}

	const workersAi = getWorkersAiBinding();
	const runtime = await resolveSiteAiRuntime(db, params.siteId, {
		instanceSecret: getEnvString('BETTER_AUTH_SECRET') || undefined,
		envOpenAiKey: getEnvString('OPENAI_API_KEY') || undefined,
		hasWorkersAi: Boolean(workersAi),
		workersAiModel: getEnvString('AI_MODEL') || undefined
	});
	if (!runtime) throw error(400, m.aichat_err_not_configured());

	const model =
		typeof body.modelOverride === 'string' && body.modelOverride.trim().length > 0 && body.modelOverride.trim().length <= 120
			? body.modelOverride.trim()
			: runtime.model;

	const history: ExtensionChatTurn[] = Array.isArray(body.history)
		? body.history
				.filter(
					(t): t is ExtensionChatTurn =>
						Boolean(t) &&
						((t as { role?: unknown }).role === 'user' || (t as { role?: unknown }).role === 'assistant') &&
						typeof (t as { content?: unknown }).content === 'string'
				)
				.slice(-12)
		: [];

	const settings = resolveSiteSettings(site.settings);

	try {
		const result = await runExtensionAiChat({
			provider: runtime.provider,
			model,
			apiKey: runtime.apiKey,
			workersAi,
			contextLabel: scope.label,
			contextSummary: scope.contextSummary,
			siteLanguage: settings.language || 'fr',
			message,
			history,
			tools: scope.definitions,
			executeTool: (name, args) => executeScopedTool(scope, name, args, execCtx)
		});
		return json(result);
	} catch (err) {
		throw error(502, err instanceof Error ? err.message : String(err));
	}
};
