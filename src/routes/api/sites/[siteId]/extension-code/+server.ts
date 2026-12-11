/**
 * LIGHTFRAME — API d'administration du dépôt de code d'une extension (Couche B1).
 *
 * Réservée aux administrateurs/propriétaires du site (`admin`) :
 *  - GET    /api/sites/:siteId/extension-code?extensionKey=<key> -> config (sans token) + brouillons
 *  - POST   /api/sites/:siteId/extension-code -> enregistrer le dépôt OU publier/rollback un brouillon
 *  - DELETE /api/sites/:siteId/extension-code?extensionKey=<key> -> déconnecter le dépôt
 */
import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { getServerD1 } from '#lib/db/server.js';
import {
	deleteExtensionCodeRepo,
	ExtensionCodeConfigError,
	getExtensionCodeDraftById,
	getExtensionCodeRepo,
	listExtensionCodeDrafts,
	resolveExtensionCodeRepo,
	saveExtensionCodeRepo,
	upsertExtensionCodeDraft
} from '#lib/server/extensions/code-repos.js';
import {
	getExtensionDraftStatus,
	publishExtensionCodeDraft,
	rollbackExtensionCodeToSha
} from '#lib/server/extensions/code-bridge.js';
import { getEnvString } from '#lib/server/platform.js';
import { requireSiteAccess } from '#lib/server/site-access.js';
import { m } from '#lib/paraglide/messages.js';

export const GET: RequestHandler = async ({ params, url, locals }) => {
	await requireSiteAccess({ locals }, params.siteId, 'admin');
	const d1 = getServerD1();
	if (!d1) throw error(503, m.common_db_unavailable());

	const extensionKey = url.searchParams.get('extensionKey')?.trim() ?? '';
	if (!extensionKey) throw error(400, m.common_invalid_request());

	try {
		const [config, drafts] = await Promise.all([
			getExtensionCodeRepo(d1, params.siteId, extensionKey),
			listExtensionCodeDrafts(d1, params.siteId, extensionKey, 20)
		]);
		return json({ config, drafts });
	} catch (err) {
		if (err instanceof ExtensionCodeConfigError) throw error(400, err.message);
		throw err;
	}
};

export const POST: RequestHandler = async ({ params, request, locals }) => {
	const { userId } = await requireSiteAccess({ locals }, params.siteId, 'admin');
	const d1 = getServerD1();
	if (!d1) throw error(503, m.common_db_unavailable());
	const secret = getEnvString('BETTER_AUTH_SECRET');
	if (!secret) throw error(500, 'Server secret unavailable.');

	const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
	if (!body) throw error(400, m.common_invalid_request());

	const extensionKey = typeof body.extensionKey === 'string' ? body.extensionKey.trim() : '';
	if (!extensionKey) throw error(400, m.common_invalid_request());

	const action = typeof body.action === 'string' ? body.action : 'save';

	try {
		if (action === 'publish') {
			const draftId = typeof body.draftId === 'string' ? body.draftId.trim() : '';
			if (!draftId) throw error(400, m.common_invalid_request());
			const repo = await resolveExtensionCodeRepo(d1, params.siteId, extensionKey, secret);
			if (!repo) throw error(404, m.common_invalid_request());
			const draft = await getExtensionCodeDraftById(d1, params.siteId, repo.extensionKey, draftId);
			if (!draft || !draft.prNumber) throw error(404, m.common_invalid_request());

			const status = await getExtensionDraftStatus(repo, draft.branchName, { prNumber: draft.prNumber });
			if (status.overall === 'failure') {
				throw error(409, 'CI checks are failing on this draft.');
			}

			const merged = await publishExtensionCodeDraft(repo, {
				prNumber: draft.prNumber,
				commitTitle: draft.summary || `Publish ${draft.branchName}`
			});
			const updated = await upsertExtensionCodeDraft(d1, {
				id: draft.id,
				siteId: params.siteId,
				extensionKey: repo.extensionKey,
				branchName: draft.branchName,
				previewUrl: status.previewUrl ?? draft.previewUrl,
				summary: draft.summary,
				status: 'published',
				mergeCommitSha: merged.mergeCommitSha
			});
			return json({ ok: true, draft: updated, mergeCommitSha: merged.mergeCommitSha });
		}

		if (action === 'rollback') {
			const draftId = typeof body.draftId === 'string' ? body.draftId.trim() : '';
			if (!draftId) throw error(400, m.common_invalid_request());
			const repo = await resolveExtensionCodeRepo(d1, params.siteId, extensionKey, secret);
			if (!repo) throw error(404, m.common_invalid_request());
			const draft = await getExtensionCodeDraftById(d1, params.siteId, repo.extensionKey, draftId);
			if (!draft || !draft.baseSha) throw error(404, m.common_invalid_request());

			const restored = await rollbackExtensionCodeToSha(repo, {
				targetSha: draft.baseSha,
				reason: `admin rollback ${draft.branchName}`
			});
			const updated = await upsertExtensionCodeDraft(d1, {
				id: draft.id,
				siteId: params.siteId,
				extensionKey: repo.extensionKey,
				branchName: draft.branchName,
				summary: draft.summary,
				status: 'reverted'
			});
			return json({ ok: true, draft: updated, commitSha: restored.commitSha });
		}

		// Default: save repository configuration
		const repoFullName = typeof body.repoFullName === 'string' ? body.repoFullName : '';
		const defaultBranch = typeof body.defaultBranch === 'string' ? body.defaultBranch : 'main';
		const rawPaths = Array.isArray(body.allowedPaths)
			? body.allowedPaths.filter((item): item is string => typeof item === 'string')
			: typeof body.allowedPaths === 'string'
				? body.allowedPaths.split(/\r?\n/)
				: [];
		const previewUrlTemplate = typeof body.previewUrlTemplate === 'string' ? body.previewUrlTemplate : null;
		const token = typeof body.token === 'string' ? body.token : undefined;

		const config = await saveExtensionCodeRepo(
			d1,
			{
				siteId: params.siteId,
				extensionKey,
				repoFullName,
				defaultBranch,
				allowedPaths: rawPaths,
				previewUrlTemplate,
				token,
				updatedBy: userId
			},
			secret
		);
		const drafts = await listExtensionCodeDrafts(d1, params.siteId, config.extensionKey, 20);
		return json({ ok: true, config, drafts });
	} catch (err) {
		if (err instanceof ExtensionCodeConfigError) throw error(400, err.message);
		throw err;
	}
};

export const DELETE: RequestHandler = async ({ params, url, locals }) => {
	await requireSiteAccess({ locals }, params.siteId, 'admin');
	const d1 = getServerD1();
	if (!d1) throw error(503, m.common_db_unavailable());

	const extensionKey = url.searchParams.get('extensionKey')?.trim() ?? '';
	if (!extensionKey) throw error(400, m.common_invalid_request());

	try {
		await deleteExtensionCodeRepo(d1, params.siteId, extensionKey);
		return json({ ok: true });
	} catch (err) {
		if (err instanceof ExtensionCodeConfigError) throw error(400, err.message);
		throw err;
	}
};
