import { isScheduled } from '#lib/utils/publish-date.js';
import type { PageServerLoad } from './$types';
import { getServerD1, getServerDb, hasD1 } from '#lib/db/server.js';
import { isSupabaseConfigured } from '#lib/supabase/client.js';
import { countNewInquiries, listInquiries } from '#lib/server/inquiries.js';
import { visitsOverview, type VisitsOverview } from '#lib/server/analytics/report.js';
import { getBackupSettings } from '#lib/server/backup/settings.js';
import { countByStatus } from '#lib/server/comments.js';
import { recentActivity, siteHealth, type ActivityItem, type ReleaseInfo } from '#lib/server/dashboard.js';
import { getSiteDomain } from '#lib/server/domains.js';
import { fetchLatestRelease, installedVersion, instanceSlug } from '#lib/server/updates.js';
import { securityDb } from '#lib/server/security/events.js';
import { requireSiteAccess, roleAtLeast } from '#lib/server/site-access.js';
import { hasExtension } from '#lib/extensions/index.js';
import type { Inquiry } from '#lib/types/inquiry.js';
import { m } from '#lib/paraglide/messages.js';

export interface DashboardCounts {
	pagesLive: number;
	postsLive: number;
	drafts: number;
	newInquiries: number;
}

/** Ce qui demande une action maintenant ; `path` est relatif à l'administration du site. */
export interface DashboardTodo {
	id: string;
	label: string;
	detail: string;
	path: string;
}

/** Étape utile pas encore faite : elle disparaît du tableau de bord une fois réalisée. */
export type DashboardStep = 'domain' | 'backups' | 'languages';

async function readRelease(): Promise<ReleaseInfo> {
	const installed = installedVersion();
	if (!instanceSlug()) return { installed, inFleet: false, latest: null };
	try {
		return { installed, inFleet: true, latest: (await fetchLatestRelease()).version };
	} catch {
		return { installed, inFleet: true, latest: null };
	}
}

export const load: PageServerLoad = async (event) => {
	const { params, parent } = event;
	const parentData = await parent();

	let counts: DashboardCounts | null = null;
	let recentInquiries: Inquiry[] = [];
	let visits: VisitsOverview | null = null;
	let activity: ActivityItem[] = [];
	const todos: DashboardTodo[] = [];
	const steps: DashboardStep[] = [];

	if (hasD1() || isSupabaseConfigured) {
		const db = getServerDb();
		const d1 = getServerD1();
		const [pages, posts, newInquiries, inquiries, artworks] = await Promise.all([
			db.getPages(params.siteId),
			db.getPosts(params.siteId),
			countNewInquiries(params.siteId),
			listInquiries(params.siteId, 5),
			hasExtension(parentData.extensions, 'gallery') ? db.getArtworks(params.siteId) : Promise.resolve([])
		]);
		const visiblePages = pages.filter((page) => !page.slug.startsWith('_'));
		counts = {
			pagesLive: visiblePages.filter((page) => page.status === 'published').length,
			// Un article programmé n'est pas encore en ligne ; il n'est pas non plus un brouillon.
			postsLive: posts.filter((post) => post.status === 'published' && !isScheduled(post.published_at)).length,
			drafts:
				visiblePages.filter((page) => page.status !== 'published').length +
				posts.filter((post) => post.status !== 'published').length,
			newInquiries
		};
		recentInquiries = inquiries;
		activity = recentActivity(pages, posts);
		if (newInquiries > 0) {
			todos.push({ id: 'inquiries', label: m.nav_inquiries(), detail: m.dash_todo_inquiries({ count: newInquiries }), path: '/inquiries' });
		}

		if (d1 && parentData.siteRole) {
			const role = parentData.siteRole;
			const now = new Date();
			const owner = roleAtLeast(role, 'owner');
			// Lu une seule fois : le contrôle de santé et l'étape « relier un domaine » partagent la réponse.
			const domainRead = owner ? getSiteDomain(d1, params.siteId) : Promise.resolve(null);
			const [overview, health, comments, domain, backups, { site }] = await Promise.all([
				visitsOverview(d1, params.siteId, now),
				siteHealth({
					content: d1,
					security: securityDb(),
					siteId: params.siteId,
					role,
					pages,
					artworks,
					now,
					readDomain: () => domainRead,
					readRelease
				}),
				// La modération est réservée aux éditeurs : un auteur ne voit ni le décompte ni le lien.
				roleAtLeast(role, 'editor') ? countByStatus(d1, params.siteId) : null,
				domainRead,
				owner ? getBackupSettings(d1, params.siteId) : null,
				requireSiteAccess(event, params.siteId, 'author')
			]);
			visits = overview;
			if (comments && comments.pending > 0) {
				todos.push({ id: 'comments', label: m.nav_comments(), detail: m.dash_todo_comments({ count: comments.pending }), path: '/comments' });
			}
			// Un contrôle de santé qui signale un défaut devient une chose à faire ; ce qui va bien n'est pas listé.
			for (const check of health) {
				if (check.status === 'warning' || check.status === 'error') {
					todos.push({ id: check.id, label: check.label, detail: check.detail, path: check.path });
				}
			}
			if (owner && !domain) steps.push('domain');
			if (owner && backups && backups.frequency === 'off' && backups.fullFrequency === 'off') steps.push('backups');
			if (roleAtLeast(role, 'admin') && (site.settings?.languages ?? []).length === 0) steps.push('languages');
		}
	}

	return {
		counts,
		recentInquiries,
		visits,
		todos,
		steps,
		activity,
		siteSlug: parentData.siteSlug,
		siteName: parentData.siteName
	};
};
