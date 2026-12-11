/**
 * LIGHTFRAME — Connecteurs MCP distants HTTP (`/admin/connectors` / `/app/sites/[siteId]/connectors`).
 * Permet à l'administrateur de brancher directement ses propres serveurs MCP HTTPS à son site
 * (secrets chiffrés AES-GCM dans la base D1 du site, connexions directes sous sa responsabilité).
 */
import { fail } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { getServerD1 } from '#lib/db/server.js';
import { listRemoteMcpTools } from '#lib/server/mcp-connectors/client.js';
import {
	MCP_CONNECTOR_PRESETS,
	McpConnectorConfigError,
	deleteMcpConnector,
	listMcpConnectors,
	recordConnectorCheck,
	resolveMcpConnector,
	toggleMcpConnector,
	upsertMcpConnector
} from '#lib/server/mcp-connectors/store.js';
import { getEnvString } from '#lib/server/platform.js';
import { requireSiteAccess } from '#lib/server/site-access.js';

export const load: PageServerLoad = async ({ locals, params }) => {
	const { site } = await requireSiteAccess({ locals }, params.siteId, 'admin');
	const d1 = getServerD1();
	if (!d1) {
		return { available: false as const, connectors: [], presets: MCP_CONNECTOR_PRESETS };
	}
	const connectors = await listMcpConnectors(d1, site.id, false);
	return {
		available: true as const,
		connectors,
		presets: MCP_CONNECTOR_PRESETS
	};
};

export const actions: Actions = {
	save: async ({ locals, params, request }) => {
		const { site, userId } = await requireSiteAccess({ locals }, params.siteId, 'admin');
		const d1 = getServerD1();
		if (!d1) return fail(503, { error: 'Database unavailable.' });
		const appSecret = getEnvString('BETTER_AUTH_SECRET');
		if (!appSecret) return fail(503, { error: 'Encryption secret unavailable.' });

		const form = await request.formData();
		const name = String(form.get('name') ?? '');
		const slug = String(form.get('slug') ?? '').trim() || undefined;
		const endpointUrl = String(form.get('endpointUrl') ?? '');
		const authHeader = String(form.get('authHeader') ?? 'Authorization');
		const authPrefix = String(form.get('authPrefix') ?? 'Bearer');
		const rawSecret = form.get('secret');
		const keepSecret = form.get('keepSecret') === '1';
		const secretValue = typeof rawSecret === 'string' ? rawSecret : '';
		const secret = keepSecret && !secretValue.trim() ? undefined : secretValue;

		try {
			const saved = await upsertMcpConnector(
				d1,
				{
					siteId: site.id,
					name,
					slug,
					endpointUrl,
					authHeader,
					authPrefix,
					secret,
					userId
				},
				appSecret
			);
			return { saved: saved.slug };
		} catch (error) {
			if (error instanceof McpConnectorConfigError) {
				return fail(400, { error: error.message });
			}
			return fail(500, { error: error instanceof Error ? error.message : String(error) });
		}
	},

	test: async ({ locals, params, request }) => {
		const { site } = await requireSiteAccess({ locals }, params.siteId, 'admin');
		const d1 = getServerD1();
		if (!d1) return fail(503, { error: 'Database unavailable.' });
		const appSecret = getEnvString('BETTER_AUTH_SECRET');
		if (!appSecret) return fail(503, { error: 'Encryption secret unavailable.' });

		const form = await request.formData();
		const id = String(form.get('id') ?? '').trim();
		if (!id) return fail(400, { error: 'Missing connector id.' });

		const resolved = await resolveMcpConnector(d1, site.id, id, appSecret);
		if (!resolved) return fail(404, { error: 'Connector not found.' });

		try {
			const tools = await listRemoteMcpTools(resolved);
			await recordConnectorCheck(d1, site.id, resolved.id, { ok: true, toolCount: tools.length });
			return { tested: { id: resolved.id, ok: true, toolCount: tools.length } };
		} catch (error) {
			const message = error instanceof Error ? error.message : String(error);
			await recordConnectorCheck(d1, site.id, resolved.id, { ok: false, error: message });
			return fail(502, { tested: { id: resolved.id, ok: false }, error: message });
		}
	},

	toggle: async ({ locals, params, request }) => {
		const { site } = await requireSiteAccess({ locals }, params.siteId, 'admin');
		const d1 = getServerD1();
		if (!d1) return fail(503, { error: 'Database unavailable.' });

		const form = await request.formData();
		const id = String(form.get('id') ?? '').trim();
		const enabled = form.get('enabled') === '1';
		if (!id) return fail(400, { error: 'Missing connector id.' });

		await toggleMcpConnector(d1, site.id, id, enabled);
		return { toggled: id };
	},

	delete: async ({ locals, params, request }) => {
		const { site } = await requireSiteAccess({ locals }, params.siteId, 'admin');
		const d1 = getServerD1();
		if (!d1) return fail(503, { error: 'Database unavailable.' });

		const form = await request.formData();
		const id = String(form.get('id') ?? '').trim();
		if (!id) return fail(400, { error: 'Missing connector id.' });

		await deleteMcpConnector(d1, site.id, id);
		return { deleted: id };
	}
};
