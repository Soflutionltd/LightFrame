/**
 * LIGHTFRAME — Outils MCP génériques pour piloter toutes les extensions du site (intégrées et satellites).
 *
 * Expose aux assistants IA externes (Claude, Cursor…) l'ensemble des outils déclarés par chaque
 * extension active (contenus, catalogue, visuel/animations, règles moteur), avec les mêmes gardes
 * de sécurité que le reste du CMS : vérification des droits (`requireSiteAccess`), assertion signée
 * courte (`X-LightFrame-Assertion`) vers les Workers satellites, et confirmation humaine
 * (`awaitingApproval`) pour les écritures.
 */
import * as z from 'zod';
import { getServerD1, getServerDb } from '#lib/db/server.js';
import {
	callSatelliteAiTool,
	discoverSatelliteAiTools,
	fetchSatelliteAiTools,
	type ExtensionAiToolDefinition
} from '#lib/extensions/ai-tools.js';
import { getExtensionManifest, isExtensionId, type ExtensionId } from '#lib/extensions/index.js';
import { activeLinkedScreens, linkedScreenSlug, type LinkedScreen } from '#lib/extensions/linked-screens.js';
import { extensionAiTools } from '#lib/extensions/server.js';
import { listExtensionCodeRepos } from '#lib/server/extensions/code-repos.js';
import { LINKED_ASSERTION_HEADER, signLinkedAssertion } from '#lib/server/linked-assertion.js';
import { getEnvString } from '#lib/server/platform.js';
import { requireSiteAccess } from '#lib/server/site-access.js';
import {
	LIVE_WRITE,
	READ_ONLY,
	approvalIdSchema,
	awaitingApproval,
	defineTool,
	eventOf,
	failure,
	liveWriteDone,
	type McpCaller,
	success
} from './shared.js';

interface DiscoveredSatelliteTool {
	definition: ExtensionAiToolDefinition;
	endpoint: string;
}

async function buildAssertionHeaders(caller: McpCaller, siteId: string): Promise<Record<string, string> | undefined> {
	const secret = getEnvString('BETTER_AUTH_SECRET');
	if (!secret) return undefined;
	const token = await signLinkedAssertion(
		{ userId: caller.userId, email: caller.email, siteId, clientId: caller.clientId },
		secret
	);
	return { [LINKED_ASSERTION_HEADER]: token };
}

/** Découvre tous les outils d'un écran satellite (endpoint principal + endpoints déclarés par section). */
async function discoverAllToolsForScreen(
	origin: string,
	screen: LinkedScreen,
	authHeaders: Record<string, string> | undefined,
	fetcher: typeof fetch = fetch
): Promise<{
	tools: DiscoveredSatelliteTool[];
	contextSummary: string;
	publicRoutes: string[];
	publicPreviewPath: string | null;
	description: string | null;
}> {
	const byName = new Map<string, DiscoveredSatelliteTool>();
	const summaries: string[] = [];

	const primary = await discoverSatelliteAiTools(origin, screen.path, screen.aiToolsEndpoint, null, fetcher, authHeaders);
	if (primary.endpoint) {
		for (const def of primary.tools) {
			if (!byName.has(def.name)) byName.set(def.name, { definition: def, endpoint: primary.endpoint });
		}
	}
	if (primary.contextSummary) summaries.push(primary.contextSummary);

	const extraEndpoints = new Set<string>();
	for (const section of screen.sections ?? []) {
		if (section.aiToolsEndpoint && section.aiToolsEndpoint !== primary.endpoint) {
			extraEndpoints.add(section.aiToolsEndpoint);
		}
	}

	for (const endpoint of extraEndpoints) {
		const res = await fetchSatelliteAiTools(origin, endpoint, null, fetcher, authHeaders);
		for (const def of res.tools) {
			if (!byName.has(def.name)) byName.set(def.name, { definition: def, endpoint });
		}
		if (res.contextSummary) summaries.push(res.contextSummary);
	}

	const mergedRoutes = new Set<string>([...(screen.publicRoutes ?? []), ...primary.publicRoutes]);
	const resolvedPreviewPath = screen.publicPreviewPath ?? primary.publicPreviewPath ?? null;
	if (resolvedPreviewPath) mergedRoutes.add(resolvedPreviewPath);

	return {
		tools: [...byName.values()],
		contextSummary: summaries.join('\n').slice(0, 2000),
		publicRoutes: [...mergedRoutes],
		publicPreviewPath: resolvedPreviewPath,
		description: screen.description || primary.description || null
	};
}

function resolveSatelliteScreen(screens: readonly LinkedScreen[], identifier: string): LinkedScreen | null {
	const needle = identifier.trim().toLowerCase();
	if (!needle) return null;
	for (const screen of screens) {
		if (screen.extensionId && screen.extensionId.toLowerCase() === needle) return screen;
		if (linkedScreenSlug(screen, screens).toLowerCase() === needle) return screen;
		if (screen.path.toLowerCase() === needle) return screen;
	}
	return null;
}

function summarizeArgs(args: Record<string, unknown>): string {
	const entries = Object.entries(args)
		.slice(0, 6)
		.map(([k, v]) => {
			const serialized = typeof v === 'string' ? v : JSON.stringify(v);
			return `${k}=${serialized.length > 80 ? `${serialized.slice(0, 77)}...` : serialized}`;
		});
	return entries.length > 0 ? entries.join(', ') : 'no arguments';
}

const extensionsList = defineTool(
	{
		name: 'extensions_list',
		title: 'List site extensions and their AI tools',
		description:
			'Lists every active extension on the site (built-in and satellite Workers), including their sections (content, catalog, visual, engine), public preview URL, and all AI tools they expose. Call this before calling extension_tool_call.',
		inputSchema: z.object({
			site_id: z.string().describe('Site id from site_overview.')
		}),
		annotations: READ_ONLY
	},
	async (caller, input) => {
		const { site } = await requireSiteAccess(eventOf(caller), input.site_id, 'author');
		const authHeaders = await buildAssertionHeaders(caller, site.id);
		const d1 = getServerD1();
		const codeRepos = d1 ? await listExtensionCodeRepos(d1, site.id) : [];
		const codeRepoByKey = new Map(codeRepos.map((r) => [r.extensionKey.toLowerCase(), r]));

		const builtinEntries = site.extensions.map((id: ExtensionId) => {
			const manifest = getExtensionManifest(id);
			const tools = extensionAiTools(id, site.extensions).map((t) => ({
				name: t.definition.name,
				description: t.definition.description,
				mutating: Boolean(t.definition.mutating),
				input_schema: t.definition.inputSchema
			}));
			return {
				extension_id: id,
				kind: 'builtin' as const,
				name: manifest.name,
				description: manifest.description,
				public_preview_url: null,
				sections: [],
				tools
			};
		});

		const activeScreens = activeLinkedScreens(site.linked_screens);
		const satelliteEntries = await Promise.all(
			activeScreens.map(async (screen) => {
				const slug = linkedScreenSlug(screen, activeScreens);
				const discovered = await discoverAllToolsForScreen(caller.origin, screen, authHeaders);
				const extKey = (screen.extensionId ?? slug).toLowerCase();
				const codeRepo = codeRepoByKey.get(extKey) ?? codeRepoByKey.get(slug.toLowerCase()) ?? null;
				return {
					extension_id: screen.extensionId ?? slug,
					slug,
					kind: 'satellite' as const,
					name: screen.label,
					description: discovered.description ?? '',
					version: screen.version ?? null,
					admin_path: screen.path,
					public_preview_url: discovered.publicPreviewPath
						? new URL(discovered.publicPreviewPath, caller.origin).toString()
						: null,
					public_routes: discovered.publicRoutes,
					code_editing_enabled: Boolean(codeRepo),
					code_repo: codeRepo?.repoFullName ?? null,
					code_allowed_paths: codeRepo?.allowedPaths ?? [],
					sections: (screen.sections ?? []).map((sec) => ({
						kind: sec.kind,
						label: sec.label,
						path: sec.path
					})),
					context_summary: discovered.contextSummary || null,
					tools: discovered.tools.map((entry) => ({
						name: entry.definition.name,
						description: entry.definition.description,
						mutating: Boolean(entry.definition.mutating),
						input_schema: entry.definition.inputSchema
					}))
				};
			})
		);

		const all = [...builtinEntries, ...satelliteEntries];
		const totalTools = all.reduce((sum, item) => sum + item.tools.length, 0);
		return success({
			conclusion:
				all.length > 0
					? `${all.length} active extension(s) exposing ${totalTools} tool(s). Call extension_tool_call to read or modify extension content, catalog, visuals, or engine rules.`
					: 'No active extension is installed on this site.',
			extensions: all
		});
	}
);

const extensionToolCall = defineTool(
	{
		name: 'extension_tool_call',
		title: 'Call an extension AI tool',
		description:
			'Executes one tool exposed by an active site extension (built-in or satellite) discovered via extensions_list: read or edit extension content, catalog items, visuals/CSS animations, or engine rules. Read-only tools run immediately; mutating tools follow the site approval policy (return approval_url unless autonomous mode is enabled).',
		inputSchema: z.object({
			site_id: z.string().describe('Site id from site_overview.'),
			extension_id: z.string().trim().min(1).max(80).describe('Extension id or slug returned by extensions_list.'),
			tool: z.string().trim().min(1).max(64).describe('Tool name returned by extensions_list.'),
			arguments: z.record(z.string(), z.unknown()).default({}).describe('Tool arguments matching its input_schema.'),
			approval_id: approvalIdSchema
		}),
		annotations: LIVE_WRITE
	},
	async (caller, input) => {
		const { site, role } = await requireSiteAccess(eventOf(caller), input.site_id, 'author');

		// 1. Built-in extension
		if (isExtensionId(input.extension_id) && site.extensions.includes(input.extension_id)) {
			const manifest = getExtensionManifest(input.extension_id);
			const extTools = extensionAiTools(input.extension_id, site.extensions);
			const target = extTools.find((t) => t.definition.name === input.tool);
			if (!target) {
				return failure(
					`Unknown tool "${input.tool}" on extension "${input.extension_id}". Call extensions_list first to see available tools.`
				);
			}

			if (target.definition.mutating) {
				await requireSiteAccess(eventOf(caller), input.site_id, 'editor');
				const summary = `${manifest.name} -> ${target.definition.name}(${summarizeArgs(input.arguments)})`;
				const pending = await awaitingApproval(caller, {
					tool: 'extension_tool_call',
					siteId: site.id,
					request: {
						site_id: site.id,
						extension_id: input.extension_id,
						tool: input.tool,
						arguments: input.arguments
					},
					approvalId: input.approval_id,
					summary,
					details: {
						kind: 'extension_action',
						extensionName: manifest.name,
						toolName: target.definition.name,
						summary
					}
				});
				if (pending) return pending;
			}

			const d1 = getServerD1();
			if (!d1) return failure('The site database is not available.');
			const result = await target.execute(input.arguments, {
				db: getServerDb(),
				d1,
				siteId: site.id,
				userId: caller.userId,
				role,
				origin: caller.origin
			});
			if (!result.ok) return failure(result.error || `Tool "${input.tool}" failed.`);

			if (target.definition.mutating) {
				return liveWriteDone(
					caller,
					{
						tool: 'extension_tool_call',
						siteId: site.id,
						summary: `${manifest.name} -> ${target.definition.name}`
					},
					{
						conclusion: `Extension "${manifest.name}" updated via "${target.definition.name}".`,
						extension_id: input.extension_id,
						tool: target.definition.name,
						data: result.data ?? null,
						refresh_hint: result.refreshHint ?? null
					}
				);
			}

			return success({
				conclusion: `Read result from "${target.definition.name}" on extension "${manifest.name}".`,
				extension_id: input.extension_id,
				tool: target.definition.name,
				data: result.data ?? null
			});
		}

		// 2. Satellite Worker extension
		const activeScreens = activeLinkedScreens(site.linked_screens);
		const screen = resolveSatelliteScreen(activeScreens, input.extension_id);
		if (!screen) {
			return failure(`Unknown or inactive extension "${input.extension_id}". Call extensions_list first.`);
		}

		const authHeaders = await buildAssertionHeaders(caller, site.id);
		const discovered = await discoverAllToolsForScreen(caller.origin, screen, authHeaders);
		const target = discovered.tools.find((entry) => entry.definition.name === input.tool);
		if (!target) {
			return failure(
				`Unknown tool "${input.tool}" on satellite extension "${screen.label}". Call extensions_list to see available tools.`
			);
		}

		if (target.definition.mutating) {
			await requireSiteAccess(eventOf(caller), input.site_id, 'editor');
			const summary = `${screen.label} -> ${target.definition.name}(${summarizeArgs(input.arguments)})`;
			const pending = await awaitingApproval(caller, {
				tool: 'extension_tool_call',
				siteId: site.id,
				request: {
					site_id: site.id,
					extension_id: input.extension_id,
					tool: input.tool,
					arguments: input.arguments
				},
				approvalId: input.approval_id,
				summary,
				details: {
					kind: 'extension_action',
					extensionName: screen.label,
					toolName: target.definition.name,
					summary
				}
			});
			if (pending) return pending;
		}

		const result = await callSatelliteAiTool(
			caller.origin,
			target.endpoint,
			target.definition.name,
			input.arguments,
			null,
			fetch,
			authHeaders
		);
		if (!result.ok) return failure(result.error || `Satellite tool "${input.tool}" failed.`);

		const previewUrl = screen.publicPreviewPath ? new URL(screen.publicPreviewPath, caller.origin).toString() : null;
		if (target.definition.mutating) {
			return liveWriteDone(
				caller,
				{
					tool: 'extension_tool_call',
					siteId: site.id,
					summary: `${screen.label} -> ${target.definition.name}`
				},
				{
					conclusion: `Extension "${screen.label}" updated via "${target.definition.name}".`,
					extension_id: input.extension_id,
					tool: target.definition.name,
					data: result.data ?? null,
					refresh_hint: result.refreshHint ?? null,
					public_preview_url: previewUrl
				}
			);
		}

		return success({
			conclusion: `Read result from "${target.definition.name}" on extension "${screen.label}".`,
			extension_id: input.extension_id,
			tool: target.definition.name,
			data: result.data ?? null,
			public_preview_url: previewUrl
		});
	}
);

export const extensionTools = [extensionsList, extensionToolCall];
