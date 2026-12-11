/**
 * LIGHTFRAME — Mint a short-lived signed draft preview URL for the mobile companion app.
 * POST /api/mobile/v1/preview-token { siteId, pagePath? }
 */

import { error, json } from '@sveltejs/kit';
import { z } from 'zod';
import type { RequestHandler } from './$types';
import {
	ASSISTANT_PREVIEW_TTL_MS,
	createPreviewToken,
	PREVIEW_TOKEN_PARAM,
	previewLandingPath
} from '#lib/server/preview.js';
import { requireSiteAccess } from '#lib/server/site-access.js';
import { isSiteInstance } from '#lib/server/site-loader.js';

const previewSchema = z.object({
	siteId: z.string().min(1).max(128),
	pagePath: z.string().max(500).optional()
});

export const POST: RequestHandler = async ({ locals, request, url }) => {
	const rawBody = await request.json().catch(() => null);
	const parsed = previewSchema.safeParse(rawBody);
	if (!parsed.success) {
		throw error(400, 'Invalid preview request');
	}

	const { site } = await requireSiteAccess({ locals }, parsed.data.siteId, 'author');
	const { token, expiresAt } = await createPreviewToken(site.id, ASSISTANT_PREVIEW_TTL_MS);

	const safePath = previewLandingPath(parsed.data.pagePath ?? '/');
	const basePath = isSiteInstance()
		? safePath
		: `/sites/${encodeURIComponent(site.slug)}${safePath === '/' ? '' : safePath}`;
	const targetUrl = new URL(basePath, url.origin);
	targetUrl.searchParams.set(PREVIEW_TOKEN_PARAM, token);

	return json(
		{
			token,
			expiresAt: expiresAt.toISOString(),
			previewUrl: targetUrl.toString()
		},
		{ headers: { 'cache-control': 'no-store' } }
	);
};
