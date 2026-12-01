/**
 * LIGHTFRAME — Utilisateurs du site : membres, rôles, invitations (administrateurs et propriétaire).
 */
import { env } from 'cloudflare:workers';
import { error, fail, redirect } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { getServerD1 } from '#lib/db/server.js';
import { m } from '#lib/paraglide/messages.js';
import { recordSecurityEvent, requestContext, securityDb } from '#lib/server/security/events.js';
import { requireSiteAccess } from '#lib/server/site-access.js';
import { isSiteInstance } from '#lib/server/site-loader.js';
import { isEmailConfigured, sendInvitationEmail } from '#lib/server/email.js';
import {
	INVITATION_DAYS,
	MemberError,
	cancelInvitation,
	changeMemberRole,
	inviteMember,
	listPendingInvitations,
	listSiteMembers,
	removeMember,
	transferOwnership,
	type Databases,
	type MembersBatchDb
} from '#lib/server/site-members.js';
import { SITE_ROLE_LABELS, assignableRoles } from '#lib/utils/site-roles.js';

function databases(): Databases {
	const content = getServerD1();
	const auth = env.AUTH_DB;
	if (!content || !auth) throw error(503, m.users_err_no_db());
	return { content, auth };
}

function actorName(locals: App.Locals): string {
	const user = locals.user as { name?: string | null; email?: string } | undefined;
	return user?.name?.trim() || user?.email || m.users_an_admin();
}

async function guarded<T>(run: () => Promise<T>) {
	try {
		return await run();
	} catch (err) {
		if (err instanceof MemberError) return fail(400, { message: err.message });
		throw err;
	}
}

export const load: PageServerLoad = async ({ locals, params }) => {
	const { site, role, userId } = await requireSiteAccess({ locals }, params.siteId, 'admin');
	const dbs = databases();
	const [members, invitations] = await Promise.all([
		listSiteMembers(dbs, site),
		listPendingInvitations(dbs.content, site.id)
	]);
	return {
		members,
		invitations,
		currentUserId: userId,
		role,
		assignable: assignableRoles(role),
		emailConfigured: await isEmailConfigured(env as unknown as Record<string, unknown>)
	};
};

export const actions: Actions = {
	invite: async ({ locals, params, request, url }) => {
		const access = await requireSiteAccess({ locals }, params.siteId, 'admin');
		const form = await request.formData();
		const dbs = databases();
		return guarded(async () => {
			const outcome = await inviteMember(dbs, access.site, access, form.get('email'), form.get('role'));
			if (outcome.kind === 'added') {
				return { added: outcome.email };
			}

			const link = `${url.origin}/invitation/${outcome.token}`;
			const workerEnv = env as unknown as Record<string, unknown>;
			if (!(await isEmailConfigured(workerEnv))) {
				return { invited: { email: outcome.email, link, emailError: m.users_email_not_configured() } };
			}
			const roleLabel = SITE_ROLE_LABELS[form.get('role') as keyof typeof SITE_ROLE_LABELS];
			try {
				await sendInvitationEmail({
					to: outcome.email,
					siteName: access.site.name,
					inviterName: actorName(locals),
					roleLabel,
					link,
					days: INVITATION_DAYS,
					env: workerEnv
				});
				return { invited: { email: outcome.email, link, emailError: null } };
			} catch (err) {
				const detail = err instanceof Error ? err.message : String(err);
				return { invited: { email: outcome.email, link, emailError: m.users_email_failed({ detail }) } };
			}
		});
	},

	role: async ({ locals, params, request }) => {
		const access = await requireSiteAccess({ locals }, params.siteId, 'admin');
		const form = await request.formData();
		const { content } = databases();
		return guarded(async () => {
			await changeMemberRole(content, access.site, access, String(form.get('userId') ?? ''), form.get('role'));
			return { done: m.users_role_updated() };
		});
	},

	remove: async ({ locals, params, request }) => {
		const access = await requireSiteAccess({ locals }, params.siteId, 'admin');
		const form = await request.formData();
		const { content } = databases();
		return guarded(async () => {
			await removeMember(content, access.site, access, String(form.get('userId') ?? ''));
			return { done: m.users_access_removed() };
		});
	},

	/** Le propriétaire cède le site à un administrateur, puis n'y a plus accès. */
	transfer: async (event) => {
		const { locals, params, request } = event;
		const access = await requireSiteAccess({ locals }, params.siteId, 'owner');
		const form = await request.formData();
		const targetId = String(form.get('userId') ?? '');
		const db = databases().content as MembersBatchDb;
		const refused = await guarded(async () => {
			await transferOwnership(db, access.site, access, targetId, form.get('confirm'));
			return null;
		});
		if (refused) return refused;
		const journal = securityDb();
		if (journal) {
			await recordSecurityEvent(journal, {
				kind: 'site_ownership_transferred',
				context: requestContext(event),
				siteId: access.site.id,
				userId: access.userId,
				email: (locals.user as { email?: string } | undefined)?.email ?? null,
				detail: { from: access.userId, to: targetId }
			});
		}
		// L'ancien propriétaire n'a plus accès à ce site : il repart de la liste de ses sites.
		throw redirect(303, isSiteInstance() ? '/' : '/app');
	},

	cancel: async ({ locals, params, request }) => {
		const { site } = await requireSiteAccess({ locals }, params.siteId, 'admin');
		const form = await request.formData();
		await cancelInvitation(databases().content, site.id, String(form.get('id') ?? ''));
		return { done: m.users_invite_cancelled() };
	}
};
