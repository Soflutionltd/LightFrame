/**
 * LIGHTFRAME — 3 outils proxy MCP pour piloter les serveurs MCP distants HTTP branchés par le site.
 *
 * Garde-fous :
 *  - réservés aux administrateurs (`admin` / `owner`),
 *  - aucun secret ni jeton jamais renvoyé à l'IA,
 *  - tout appel non déclaré `readOnlyHint: true` passe par l'accord humain (`awaitingApproval`).
 */
import * as z from 'zod';
import { getServerD1 } from '#lib/db/server.js';
import { callRemoteMcpTool, listRemoteMcpTools } from '#lib/server/mcp-connectors/client.js';
import {
	listMcpConnectors,
	recordConnectorCheck,
	resolveMcpConnector
} from '#lib/server/mcp-connectors/store.js';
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
	success
} from './shared.js';

const NO_DATABASE = 'The site database is not available.';

function summarizeArgs(args: Record<string, unknown>): string {
	const parts = Object.entries(args)
		.slice(0, 5)
		.map(([k, v]) => {
			const val = typeof v === 'string' ? v : JSON.stringify(v);
			return `${k}=${val.length > 60 ? `${val.slice(0, 57)}...` : val}`;
		});
	return parts.length > 0 ? parts.join(', ') : 'no arguments';
}

const connectorsList = defineTool(
	{
		name: 'connectors_list',
		title: 'List connected remote HTTP MCP servers',
		description:
			'Lists remote HTTP MCP connectors configured directly by this site\'s administrator (e.g. Supabase, GitHub, Stripe, Notion, custom HTTP MCPs). Call connector_tools to inspect one connector\'s tools before calling connector_call.',
		inputSchema: z.object({
			site_id: z.string().describe('Site id from site_overview.')
		}),
		annotations: READ_ONLY
	},
	async (caller, input) => {
		const { site } = await requireSiteAccess(eventOf(caller), input.site_id, 'admin');
		const d1 = getServerD1();
		if (!d1) return failure(NO_DATABASE);

		const connectors = await listMcpConnectors(d1, site.id, true);
		return success({
			conclusion:
				connectors.length > 0
					? `${connectors.length} remote HTTP MCP connector(s) enabled on "${site.name}". Call connector_tools to discover their tools.`
					: `No remote HTTP MCP connector is enabled on "${site.name}". An administrator can connect one in /admin/connectors.`,
			connectors: connectors.map((c) => ({
				slug: c.slug,
				name: c.name,
				endpoint_url: c.endpointUrl,
				last_status: c.lastStatus,
				tool_count: c.toolCount
			}))
		});
	}
);

const connectorToolsList = defineTool(
	{
		name: 'connector_tools',
		title: 'List tools of a remote HTTP MCP connector',
		description:
			'Connects directly to one enabled remote HTTP MCP connector of this site and returns its available tools, schemas, and whether each tool is read-only.',
		inputSchema: z.object({
			site_id: z.string().describe('Site id from site_overview.'),
			connector: z.string().trim().min(1).max(64).describe('Connector slug from connectors_list.')
		}),
		annotations: READ_ONLY
	},
	async (caller, input) => {
		const { site } = await requireSiteAccess(eventOf(caller), input.site_id, 'admin');
		const d1 = getServerD1();
		if (!d1) return failure(NO_DATABASE);
		const appSecret = getEnvString('BETTER_AUTH_SECRET');
		if (!appSecret) return failure('Server encryption secret is not configured.');

		const resolved = await resolveMcpConnector(d1, site.id, input.connector, appSecret);
		if (!resolved || !resolved.enabled) {
			return failure(`No enabled MCP connector "${input.connector}" found on this site.`);
		}

		try {
			const tools = await listRemoteMcpTools(resolved);
			await recordConnectorCheck(d1, site.id, resolved.id, { ok: true, toolCount: tools.length });
			return success({
				conclusion: `Connector "${resolved.name}" exposes ${tools.length} tool(s).`,
				connector: { slug: resolved.slug, name: resolved.name },
				tools: tools.map((t) => ({
					name: t.name,
					description: t.description,
					read_only: t.readOnly,
					input_schema: t.inputSchema
				}))
			});
		} catch (error) {
			const message = error instanceof Error ? error.message : String(error);
			await recordConnectorCheck(d1, site.id, resolved.id, { ok: false, error: message });
			return failure(`Failed to reach connector "${resolved.name}": ${message}`);
		}
	}
);

const connectorCall = defineTool(
	{
		name: 'connector_call',
		title: 'Call a tool on a remote HTTP MCP connector',
		description:
			'Executes one tool on a remote HTTP MCP connector configured on this site. Tools explicitly marked read_only run immediately; all other tools require human approval first.',
		inputSchema: z.object({
			site_id: z.string().describe('Site id from site_overview.'),
			connector: z.string().trim().min(1).max(64).describe('Connector slug from connectors_list.'),
			tool: z.string().trim().min(1).max(120).describe('Tool name from connector_tools.'),
			arguments: z.record(z.string(), z.unknown()).default({}),
			approval_id: approvalIdSchema
		}),
		annotations: LIVE_WRITE
	},
	async (caller, input) => {
		const { site } = await requireSiteAccess(eventOf(caller), input.site_id, 'admin');
		const d1 = getServerD1();
		if (!d1) return failure(NO_DATABASE);
		const appSecret = getEnvString('BETTER_AUTH_SECRET');
		if (!appSecret) return failure('Server encryption secret is not configured.');

		const resolved = await resolveMcpConnector(d1, site.id, input.connector, appSecret);
		if (!resolved || !resolved.enabled) {
			return failure(`No enabled MCP connector "${input.connector}" found on this site.`);
		}

		let targetReadOnly = false;
		try {
			const remoteTools = await listRemoteMcpTools(resolved);
			const found = remoteTools.find((t) => t.name === input.tool);
			if (!found) {
				return failure(`Unknown tool "${input.tool}" on connector "${resolved.name}". Call connector_tools first.`);
			}
			targetReadOnly = found.readOnly;
		} catch (error) {
			return failure(
				`Could not verify tool "${input.tool}" on connector "${resolved.name}": ${error instanceof Error ? error.message : String(error)}`
			);
		}

		const summary = `${resolved.name} -> ${input.tool}(${summarizeArgs(input.arguments)})`;
		if (!targetReadOnly) {
			const pending = await awaitingApproval(caller, {
				tool: 'connector_call',
				siteId: site.id,
				request: {
					site_id: site.id,
					connector: resolved.slug,
					tool: input.tool,
					arguments: input.arguments
				},
				approvalId: input.approval_id,
				summary,
				details: {
					kind: 'connector_call',
					connectorName: resolved.name,
					toolName: input.tool,
					summary
				}
			});
			if (pending) return pending;
		}

		try {
			const res = await callRemoteMcpTool(resolved, input.tool, input.arguments);
			if (!res.ok) {
				return failure(
					typeof res.error === 'string'
						? res.error
						: `Connector "${resolved.name}" returned an error: ${JSON.stringify(res.content ?? {})}`
				);
			}
			if (targetReadOnly) {
				return success({
					conclusion: `Connector "${resolved.name}" executed "${input.tool}".`,
					connector: resolved.slug,
					tool: input.tool,
					content: res.content
				});
			}
			return liveWriteDone(
				caller,
				{ tool: 'connector_call', siteId: site.id, summary },
				{
					conclusion: `Connector "${resolved.name}" executed "${input.tool}".`,
					connector: resolved.slug,
					tool: input.tool,
					content: res.content
				}
			);
		} catch (error) {
			return failure(
				`Failed to run "${input.tool}" on connector "${resolved.name}": ${error instanceof Error ? error.message : String(error)}`
			);
		}
	}
);

export const connectorTools = [connectorsList, connectorToolsList, connectorCall];
