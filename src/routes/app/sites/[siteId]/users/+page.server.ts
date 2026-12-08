/**
 * LIGHTFRAME — Utilisateurs du site : membres, rôles, invitations, et transfert vérifié du rôle de
 * super administrateur (super-admin-transfer.ts).
 */
import { env } from 'cloudflare:workers';
import { error, fail } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { getServerD1 } from '#lib/db/server.js';
import { m } from '#lib/paraglide/messages.js';
import { recordSecurityEvent, requestContext, securityDb } from '#lib/server/security/events.js';
import { requireSiteAccess } from '#lib/server/site-access.js';
import {
	isEmailConfigured,
	sendInvitationEmail,
	sendSuperAdminCodeEmail,
	sendSuperAdminDesignationEmail,
	sendSuperAdminStartedEmail
} from '#lib/server/email.js';
import { StepUpError, verifySessionPassword, verifySessionTotp } from '#lib/server/step-up.js';
import {
	TRANSFER_CODE_MINUTES,
	TransferError,
	cancelTransfer,
	confirmOwnerCode,
	findActiveTransfer,
	startTransfer
} from '#lib/server/super-admin-transfer.js';
import {
	INVITATION_DAYS,
	MemberError,
	cancelInvitation,
	changeMemberRole,
	inviteMember,
	listPendingInvitations,
	listSiteMembers,
	removeMember,
	type Databases,
	type MembersBatchDb
} from '#lib/server/site-members.js';
import { SITE_ROLE_DESCRIPTIONS, SITE_ROLE_LABELS, assignableRoles } from '#lib/utils/site-roles.js';

function databases(): Databases {
	const content = getServerD1();
	const auth = env.AUTH_DB;
	if (!content || !auth) throw error(503, m.users_err_no_db());
	return { content, auth };
}

function sessionUser(locals: App.Locals): { email: string; twoFactor: boolean; locale: unknown } {
	const user = locals.user as { email?: unknown; twoFactorEnabled?: unknown; locale?: unknown } | undefined;
	if (typeof user?.email !== 'string') throw error(401);
	return { email: user.email.toLowerCase(), twoFactor: user.twoFactorEnabled === true, locale: user.locale };
}

async function guarded<T>(run: () => Promise<T>) {
	try {
		return await run();
	} catch (err) {
		if (err instanceof MemberError || err instanceof TransferError || err instanceof StepUpError) {
			return fail(400, { message: err.message });
		}
		throw err;
	}
}

function workerEnv(): Record<string, unknown> {
	return env as unknown as Record<string, unknown>;
}

export const load: PageServerLoad = async ({ locals, params }) => {
	const { site, role, userId } = await requireSiteAccess({ locals }, params.siteId, 'admin');
	const dbs = databases();
	const [members, invitations, transfer] = await Promise.all([
		listSiteMembers(dbs, site),
		listPendingInvitations(dbs.content, site.id),
		role === 'owner' ? findActiveTransfer(dbs.content, site.id) : Promise.resolve(null)
	]);
	return {
		members,
		invitations,
		transfer: transfer && { toEmail: transfer.toEmail, status: transfer.status, expiresAt: transfer.expiresAt },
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
			if (!(await isEmailConfigured(workerEnv()))) {
				return { invited: { email: outcome.email, link, emailError: m.users_email_not_configured() } };
			}
			const role = form.get('role') as keyof typeof SITE_ROLE_LABELS;
			const roleLabel = SITE_ROLE_LABELS[role];
			try {
				await sendInvitationEmail({
					to: outcome.email,
					siteName: access.site.name,
					roleLabel,
					roleDescription: SITE_ROLE_DESCRIPTIONS[role],
					link,
					days: INVITATION_DAYS,
					env: workerEnv()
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

	/**
	 * Le super administrateur lance le transfert : nom du site retapé, mot de passe et code de double
	 * authentification revérifiés, puis un code part à son adresse e-mail.
	 */
	transferStart: async (event) => {
		const { locals, params, request, url } = event;
		const access = await requireSiteAccess({ locals }, params.siteId, 'owner');
		const owner = sessionUser(locals);
		const form = await request.formData();
		if (!(await isEmailConfigured(workerEnv()))) return fail(400, { message: m.sa_err_no_email() });
		const db = databases().content as MembersBatchDb;
		return guarded(async () => {
			const actor = { userId: access.userId, email: owner.email, twoFactor: owner.twoFactor, context: requestContext(event) };
			await verifySessionPassword(url.origin, request.headers, form.get('password'), actor);
			await verifySessionTotp(url.origin, request.headers, form.get('totp'), actor);
			const started = await startTransfer(
				db,
				access.site,
				{ userId: access.userId, email: owner.email },
				{ email: form.get('email'), keepPrevious: form.get('keep') === 'on', confirmation: form.get('confirm') }
			);
			try {
				await sendSuperAdminCodeEmail({
					to: owner.email,
					siteName: access.site.name,
					origin: url.origin,
					code: started.code,
					minutes: TRANSFER_CODE_MINUTES,
					successorEmail: started.toEmail,
					locale: owner.locale,
					env: workerEnv()
				});
			} catch (err) {
				await cancelTransfer(db, access.site.id);
				return fail(502, { message: m.sa_err_email({ detail: err instanceof Error ? err.message : String(err) }) });
			}
			return { saCodeSent: owner.email, saCodeMinutes: TRANSFER_CODE_MINUTES };
		});
	},

	/** Le super administrateur confirme avec le code reçu : le remplaçant reçoit son lien. */
	transferCode: async (event) => {
		const { locals, params, request, url } = event;
		const access = await requireSiteAccess({ locals }, params.siteId, 'owner');
		const owner = sessionUser(locals);
		const form = await request.formData();
		const dbs = databases();
		return guarded(async () => {
			const { transfer, token, cancelToken } = await confirmOwnerCode(dbs.content, access.site.id, access.userId, form.get('code'));
			const context = requestContext(event);
			const link = `${url.origin}/super-admin/${token}`;
			const base = { siteName: access.site.name, origin: url.origin, env: workerEnv() };

			// Le lien du remplaçant part d'abord : journal et alertes ne doivent pas l'empêcher.
			let linkError: string | null = null;
			try {
				await sendSuperAdminDesignationEmail({
					...base,
					to: transfer.toEmail,
					link,
					expiresAt: transfer.expiresAt,
					roleLabel: SITE_ROLE_LABELS.owner,
					roleDescription: SITE_ROLE_DESCRIPTIONS.owner
				});
			} catch (err) {
				linkError = err instanceof Error ? err.message : String(err);
			}

			// Journal et alertes : un échec est noté, il n'annule pas la demande.
			try {
				const journal = securityDb();
				if (journal) {
					await recordSecurityEvent(journal, {
						kind: 'super_admin_transfer_requested',
						context,
						siteId: access.site.id,
						userId: access.userId,
						email: owner.email,
						detail: { to: transfer.toEmail, keepPrevious: transfer.keepPrevious }
					});
				}
				const alerts = [
					sendSuperAdminStartedEmail({
						...base,
						to: owner.email,
						successorEmail: transfer.toEmail,
						ip: context.ip,
						cancelLink: `${url.origin}/super-admin/cancel/${cancelToken}`,
						locale: owner.locale
					}),
					...(await listSiteMembers(dbs, access.site))
						.filter((member) => member.role === 'admin')
						.map((member) => sendSuperAdminStartedEmail({ ...base, to: member.email, successorEmail: transfer.toEmail, ip: context.ip }))
				];
				for (const outcome of await Promise.allSettled(alerts)) {
					if (outcome.status === 'rejected') console.error('[super-admin] alerte non envoyée', outcome.reason);
				}
			} catch (err) {
				console.error('[super-admin] journal ou alertes en échec', err);
			}

			if (linkError !== null) return { saSent: transfer.toEmail, saLink: link, saLinkError: linkError };
			return { saSent: transfer.toEmail, saLink: null, saLinkError: null };
		});
	},

	transferCancel: async (event) => {
		const { locals, params } = event;
		const access = await requireSiteAccess({ locals }, params.siteId, 'owner');
		if (await cancelTransfer(databases().content, access.site.id)) {
			const journal = securityDb();
			if (journal) {
				await recordSecurityEvent(journal, {
					kind: 'super_admin_transfer_cancelled',
					context: requestContext(event),
					siteId: access.site.id,
					userId: access.userId,
					email: sessionUser(locals).email
				});
			}
		}
		return { done: m.sa_cancelled() };
	},

	cancel: async ({ locals, params, request }) => {
		const { site } = await requireSiteAccess({ locals }, params.siteId, 'admin');
		const form = await request.formData();
		await cancelInvitation(databases().content, site.id, String(form.get('id') ?? ''));
		return { done: m.users_invite_cancelled() };
	}
};
