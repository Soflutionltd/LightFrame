/**
 * LIGHTFRAME - Publication programmée d'une page
 * PUT    /api/pages/:pageId/schedule { at: ISO }  → le brouillon partira en ligne à cette date
 * DELETE /api/pages/:pageId/schedule              → programmation levée
 */

import { error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { getServerD1 } from '#lib/db/server.js';
import { schedulePage } from '#lib/server/cms/schedule.js';
import { parseScheduleDate } from '#lib/utils/publish-date.js';
import { requirePageAccess } from '#lib/server/site-access.js';
import { m } from '#lib/paraglide/messages.js';

const MESSAGES = {
	invalid: () => m.sched_err_invalid(),
	past: () => m.sched_err_past(),
	too_far: () => m.sched_err_too_far()
};

export const PUT: RequestHandler = async ({ params, locals, request }) => {
	const { userId } = await requirePageAccess({ locals }, params.pageId, 'editor');
	const db = getServerD1();
	if (!db) throw error(503, m.common_db_unavailable());
	const body = (await request.json().catch(() => null)) as { at?: unknown } | null;
	const parsed = parseScheduleDate(body?.at);
	if ('error' in parsed) throw error(400, MESSAGES[parsed.error]());
	await schedulePage(db, params.pageId, parsed.at, userId);
	return Response.json({ publish_at: parsed.at });
};

export const DELETE: RequestHandler = async ({ params, locals }) => {
	const { userId } = await requirePageAccess({ locals }, params.pageId, 'editor');
	const db = getServerD1();
	if (!db) throw error(503, m.common_db_unavailable());
	await schedulePage(db, params.pageId, null, userId);
	return Response.json({ publish_at: null });
};
