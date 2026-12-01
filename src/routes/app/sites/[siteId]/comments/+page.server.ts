/**
 * LIGHTFRAME — Modération des commentaires des articles (admin).
 */
import { fail } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { getServerD1 } from '#lib/db/server.js';
import { requireSiteAccess } from '#lib/server/site-access.js';
import {
	ADMIN_PAGE_SIZE,
	countByStatus,
	deleteForever,
	emptyStatus,
	listForModeration,
	replyAsStaff,
	setStatus,
	type CommentDb
} from '#lib/server/comments.js';
import { COMMENT_LIMITS, COMMENT_STATUSES, type CommentStatus } from '#lib/utils/comments.js';
import { resolveSiteSettings } from '#lib/utils/site-settings.js';
import { m } from '#lib/paraglide/messages.js';

const isStatus = (value: unknown): value is CommentStatus => COMMENT_STATUSES.includes(value as CommentStatus);
const commentDb = () => getServerD1() as CommentDb | null;

export const load: PageServerLoad = async (event) => {
	const { site } = await requireSiteAccess(event, event.params.siteId, 'editor');
	const db = commentDb();
	const requested = event.url.searchParams.get('status');
	const status: CommentStatus = isStatus(requested) ? requested : 'pending';
	const page = Math.max(1, Math.min(1000, Number.parseInt(event.url.searchParams.get('page') ?? '1', 10) || 1));
	if (!db) return { available: false, enabled: false, status, page, pageSize: ADMIN_PAGE_SIZE, counts: { pending: 0, approved: 0, spam: 0, trash: 0 }, comments: [] };
	const [counts, comments] = await Promise.all([countByStatus(db, site.id), listForModeration(db, site.id, status, page)]);
	return { available: true, enabled: resolveSiteSettings(site.settings).comments, status, page, pageSize: ADMIN_PAGE_SIZE, counts, comments };
};

/** Identifiants envoyés par le formulaire (un ou plusieurs), bornés. */
function ids(form: FormData): string[] {
	return form
		.getAll('id')
		.map(String)
		.filter((id) => id.length > 0 && id.length <= 64)
		.slice(0, 100);
}

export const actions: Actions = {
	setStatus: async (event) => {
		const { site } = await requireSiteAccess(event, event.params.siteId, 'editor');
		const db = commentDb();
		if (!db) return fail(503, { message: m.common_no_db() });
		const form = await event.request.formData();
		const status = form.get('status');
		const chosen = ids(form);
		if (!isStatus(status) || chosen.length === 0) return fail(400, { message: m.common_invalid_request() });
		await setStatus(db, site.id, chosen, status);
		return { success: true };
	},

	delete: async (event) => {
		const { site } = await requireSiteAccess(event, event.params.siteId, 'editor');
		const db = commentDb();
		if (!db) return fail(503, { message: m.common_no_db() });
		const chosen = ids(await event.request.formData());
		if (chosen.length === 0) return fail(400, { message: m.common_invalid_request() });
		await deleteForever(db, site.id, chosen);
		return { success: true };
	},

	empty: async (event) => {
		const { site } = await requireSiteAccess(event, event.params.siteId, 'editor');
		const db = commentDb();
		if (!db) return fail(503, { message: m.common_no_db() });
		const status = (await event.request.formData()).get('status');
		if (status !== 'trash' && status !== 'spam') return fail(400, { message: m.common_invalid_request() });
		return { success: true, removed: await emptyStatus(db, site.id, status) };
	},

	reply: async (event) => {
		const { site, userId } = await requireSiteAccess(event, event.params.siteId, 'editor');
		const db = commentDb();
		if (!db) return fail(503, { message: m.common_no_db() });
		const form = await event.request.formData();
		const parentId = String(form.get('id') ?? '');
		const content = String(form.get('content') ?? '').trim();
		if (!parentId || content.length < COMMENT_LIMITS.contentMin) return fail(400, { message: m.cm_reply_empty() });
		if (content.length > COMMENT_LIMITS.content) return fail(400, { message: m.cm_reply_long({ max: COMMENT_LIMITS.content }) });
		const user = event.locals.user as { name?: unknown; email?: unknown } | undefined;
		const name = typeof user?.name === 'string' && user.name.trim() ? user.name.trim() : site.name;
		const created = await replyAsStaff(db, site.id, parentId, { id: userId, name }, content);
		if (!created) return fail(404, { message: m.common_invalid_request() });
		return { success: true, replied: parentId };
	}
};
