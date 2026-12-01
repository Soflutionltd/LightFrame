/**
 * LIGHTFRAME — Demandes reçues depuis le site public (admin).
 */
import { fail } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { getServerD1 } from '#lib/db/server.js';
import { listInquiries } from '#lib/server/inquiries.js';
import { requireSiteAccess } from '#lib/server/site-access.js';
import type { InquiryStatus } from '#lib/types/inquiry.js';
import { m } from '#lib/paraglide/messages.js';

const STATUSES: InquiryStatus[] = ['new', 'read', 'answered', 'archived'];

export const load: PageServerLoad = async ({ params }) => {
	const inquiries = await listInquiries(params.siteId);
	return { inquiries, available: getServerD1() !== null };
};

export const actions: Actions = {
	/** Change le statut d'une demande (lu, répondu, archivé). */
	setStatus: async ({ request, params, locals }) => {
		const db = getServerD1();
		if (!db) return fail(503, { message: m.common_no_db() });
		await requireSiteAccess({ locals }, params.siteId, 'author');

		const form = await request.formData();
		const id = String(form.get('id') ?? '');
		const status = String(form.get('status') ?? '');

		if (!id || !STATUSES.includes(status as InquiryStatus)) {
			return fail(400, { message: m.common_invalid_request() });
		}

		await db
			.prepare('UPDATE inquiries SET status = ?, updated_at = ? WHERE id = ? AND site_id = ?')
			.bind(status, new Date().toISOString(), id, params.siteId)
			.run();

		return { success: true };
	}
};
