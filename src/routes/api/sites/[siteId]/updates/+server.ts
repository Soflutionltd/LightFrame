/**
 * LIGHTFRAME — API de mise à jour manuelle de l'instance depuis l'administration.
 * GET  /api/sites/:siteId/updates  → état courant (version disponible, suivi en direct)
 * POST /api/sites/:siteId/updates  → lance la mise à jour manuelle (flotte, jeton enregistré ou jeton ponctuel)
 */

import type { RequestHandler } from './$types';
import { hasD1 } from '#lib/db/server.js';
import { getLocale } from '#lib/i18n.js';
import { m } from '#lib/paraglide/messages.js';
import { requireSiteAccess } from '#lib/server/site-access.js';
import { isSiteInstance } from '#lib/server/site-loader.js';
import {
	fetchLatestRelease,
	installedVersion,
	loadAdminUpdateSummary,
	ManualUpdateValidationError,
	rememberPublicOrigin,
	requestUpdate
} from '#lib/server/updates.js';
import { updateKind } from '#lib/utils/semver.js';

interface ManualUpdatePayload {
	token?: unknown;
	accountId?: unknown;
	workerName?: unknown;
	remember?: unknown;
}

function errorMessage(error: unknown): string {
	return error instanceof Error ? error.message : String(error);
}

export const GET: RequestHandler = async ({ params, locals }) => {
	if (!isSiteInstance()) {
		return Response.json({ error: m.upd_err_not_here() }, { status: 403 });
	}
	await requireSiteAccess({ locals }, params.siteId, 'admin');

	const summary = await loadAdminUpdateSummary({
		canUpdate: true,
		writable: hasD1(),
		locale: getLocale()
	});

	return Response.json({ summary });
};

export const POST: RequestHandler = async ({ params, locals, request, url }) => {
	if (!isSiteInstance()) {
		return Response.json({ error: m.upd_err_not_here() }, { status: 403 });
	}
	await requireSiteAccess({ locals }, params.siteId, 'admin');

	let body: ManualUpdatePayload = {};
	const contentType = request.headers.get('content-type') ?? '';
	if (contentType.includes('application/json')) {
		try {
			const parsed = await request.json();
			if (parsed && typeof parsed === 'object') {
				body = parsed as ManualUpdatePayload;
			}
		} catch {
			return Response.json({ error: m.upd_err_release_invalid() }, { status: 400 });
		}
	}

	const rawToken = typeof body.token === 'string' ? body.token.trim() : '';
	const accountId = typeof body.accountId === 'string' ? body.accountId.trim() : undefined;
	const workerName = typeof body.workerName === 'string' ? body.workerName.trim() : undefined;
	const remember = body.remember === true;

	if (rawToken && remember && !hasD1()) {
		return Response.json({ error: m.upd_err_db_write() }, { status: 503 });
	}

	try {
		const latest = await fetchLatestRelease();
		if (!updateKind(installedVersion(), latest.version)) {
			return Response.json({ error: m.upd_err_up_to_date() }, { status: 400 });
		}

		if (hasD1()) {
			await rememberPublicOrigin(url.origin).catch(() => undefined);
		}

		const { savedToken } = await requestUpdate(
			latest.version,
			url.origin,
			rawToken
				? {
						credentials: {
							token: rawToken,
							accountId,
							workerName,
							remember
						}
					}
				: undefined
		);

		const summary = await loadAdminUpdateSummary({
			canUpdate: true,
			writable: hasD1(),
			locale: getLocale()
		});

		return Response.json({
			requested: latest.version,
			savedToken,
			summary
		});
	} catch (error) {
		const status = error instanceof ManualUpdateValidationError ? 400 : 502;
		return Response.json({ error: errorMessage(error) }, { status });
	}
};
