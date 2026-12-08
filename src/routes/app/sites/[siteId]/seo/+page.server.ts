/**
 * LIGHTFRAME — Référencement du site (admin) : audit SEO du site entier, redirections,
 * adresses introuvables et IndexNow.
 */
import { error, fail } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { getServerD1, getServerDb } from '#lib/db/server.js';
import {
	deleteRedirect,
	dismissNotFound,
	getRedirect,
	listNotFound,
	listRedirects,
	pageUrlPath,
	restoreRedirect,
	saveRedirect,
	validateRedirect,
	type Redirect,
	type RedirectStatus
} from '#lib/db/redirects.js';
import { siteLivePages } from '#lib/server/seo-redirects.js';
import { MAX_BULK_LINES, fixFor, type RedirectIssueCode } from '#lib/utils/redirect-issues.js';
import { indexNowState, setIndexNowEnabled, siteOrigin, submitToIndexNow } from '#lib/server/indexnow.js';
import { siteSitemapEntries } from '#lib/server/seo.js';
import { extensionSitemapEntries } from '#lib/extensions/server.js';
import { publishedPostEntries } from '#lib/server/blog.js';
import { isSiteInstance } from '#lib/server/site-loader.js';
import { requirePageAccess, requireSiteAccess, roleAtLeast } from '#lib/server/site-access.js';
import { sitePublishedArtworks } from '#lib/server/extensions.js';
import { pruneSpeedScans, scanOrigin, scanSitePages, scheduleSpeedScan } from '#lib/server/speed-scan.js';
import { FIX_MAX_LENGTH, fetchSiteChecks, loadSiteChecks, saveSiteChecks, seoAuditTargets, siteSeoAudit } from '#lib/server/seo-site-audit.js';
import { updatePageDraft } from '#lib/server/cms/pages.js';
import type { SeoFixField } from '#lib/types/seo-audit.js';
import { DESCRIPTION_MAX, DESCRIPTION_MIN, TITLE_MAX, TITLE_MIN } from 'lightframe-audit';
import { m } from '#lib/paraglide/messages.js';

/** Pages lues par requête : l'écran envoie le site par lots et fait avancer sa barre à chaque réponse. */
const ANALYZE_BATCH = 8;

export const load: PageServerLoad = async ({ params, locals, url }) => {
	const { site, role } = await requireSiteAccess({ locals }, params.siteId, 'author');
	const d1 = getServerD1();
	if (!d1) {
		return { available: false as const, canManage: false };
	}

	const [targets, redirects, notFound, indexNow, livePages] = await Promise.all([
		seoAuditTargets(getServerDb(), site),
		listRedirects(d1, site.id),
		listNotFound(d1, site.id),
		indexNowState(d1, site.id),
		siteLivePages(d1, site)
	]);
	const audit = await siteSeoAudit({ db: d1, site, targets });
	const livePaths = new Set(livePages.map((entry) => entry.path));

	return {
		available: true as const,
		canManage: roleAtLeast(role, 'editor'),
		auditable: isSiteInstance() && scanOrigin(site, url.origin) !== null,
		origin: siteOrigin(site, url.origin),
		audit,
		auditPaths: targets.map((target) => target.path),
		analyzeBatch: ANALYZE_BATCH,
		fixRanges: {
			title: { min: TITLE_MIN, max: TITLE_MAX },
			description: { min: DESCRIPTION_MIN, max: DESCRIPTION_MAX }
		},
		redirects,
		livePages,
		notFound: notFound.filter((entry) => !livePaths.has(entry.path)),
		indexNow
	};
};

async function managerContext(event: Parameters<Actions[string]>[0]) {
	const d1 = getServerD1();
	if (!d1) throw error(503, m.common_no_db());
	const { site } = await requireSiteAccess(
		{ locals: event.locals },
		event.params.siteId ?? '',
		'editor'
	);
	return { d1, site, form: await event.request.formData() };
}

export const actions: Actions = {
	/**
	 * Audit SEO des pages données (`path`, répété), lues comme un visiteur. Le premier lot (`first`)
	 * lit aussi ce qui vaut pour tout le site : plan du site, robots.txt, page 404.
	 */
	analyze: async ({ params, locals, request, url, fetch }) => {
		const { site } = await requireSiteAccess({ locals }, params.siteId ?? '', 'author');
		const d1 = getServerD1();
		if (!d1) return fail(400, { action: 'analyze', message: m.common_no_db() });
		const origin = scanOrigin(site, url.origin);
		if (!isSiteInstance() || !origin) return fail(400, { action: 'analyze', message: m.seo_audit_unavailable() });
		const form = await request.formData();
		const live = (await seoAuditTargets(getServerDb(), site)).map((target) => target.path);
		const paths = [...new Set(form.getAll('path').map((value) => String(value).trim()))].filter(Boolean);
		if (paths.length === 0 || paths.length > ANALYZE_BATCH || paths.some((path) => !live.includes(path))) {
			return fail(400, { action: 'analyze', message: m.seo_audit_not_published() });
		}
		if (form.get('first') === '1') {
			await pruneSpeedScans(d1, site.id, live);
			await saveSiteChecks(d1, site.id, await fetchSiteChecks(origin, fetch));
		}
		const sitemapPaths = (await loadSiteChecks(d1, site.id))?.sitemapPaths ?? [];
		const outcome = await scanSitePages({ db: d1, siteId: site.id, origin, paths, fetchFn: fetch, knownPaths: [...live, ...sitemapPaths] });
		return { action: 'analyze', success: true, scanned: outcome.scanned, unread: outcome.failed.length };
	},

	/**
	 * « Corriger » : change le titre ou la description SEO d'une page, et rien d'autre, par le même
	 * chemin que les réglages de la page. Sur une page en ligne, ce champ n'a pas de brouillon : il
	 * faut le rôle qui permet de publier. La page est ensuite relue en arrière-plan.
	 */
	fix: async ({ params, locals, request, url, fetch }) => {
		const { site } = await requireSiteAccess({ locals }, params.siteId ?? '', 'author');
		const form = await request.formData();
		const field = String(form.get('field') ?? '') as SeoFixField;
		const value = String(form.get('value') ?? '').trim();
		if (field !== 'title' && field !== 'description') return fail(400, { action: 'fix', message: m.common_invalid_request() });
		if (!value || value.length > FIX_MAX_LENGTH[field]) return fail(400, { action: 'fix', message: m.seo_fix_length({ max: FIX_MAX_LENGTH[field] }) });
		const pageId = String(form.get('pageId') ?? '');
		const { page: current } = await requirePageAccess({ locals }, pageId, 'author');
		if (current.site_id !== site.id) return fail(404, { action: 'fix', message: m.common_invalid_request() });
		// En ligne, ce champ change le site public : même rôle que pour publier.
		const { page, userId } = await requirePageAccess({ locals }, pageId, current.status === 'published' ? 'editor' : 'author');
		await updatePageDraft(page.id, { seo: { ...(page.seo ?? {}), [field]: value } }, { editorId: userId });
		if (page.status === 'published') scheduleSpeedScan(site.id, url.origin, pageUrlPath(page), fetch);
		return { action: 'fix', success: true, pageId: page.id, field };
	},

	addRedirect: async (event) => {
		const { d1, site, form } = await managerContext(event);
		const status = Number(form.get('status')) === 302 ? 302 : 301;
		const rawFrom = String(form.get('from') ?? '');
		const livePaths = new Set((await siteLivePages(d1, site)).map((entry) => entry.path));
		try {
			const { from, to } = validateRedirect(rawFrom, String(form.get('to') ?? ''));
			if (livePaths.has(from)) throw new Error(m.seo_err_shadowed());
			await saveRedirect(d1, { siteId: site.id, from, to, status: status as RedirectStatus, source: 'manual' });
		} catch (cause) {
			return fail(400, {
				action: 'addRedirect',
				from: rawFrom,
				message: cause instanceof Error ? cause.message : m.seo_redirect_refused()
			});
		}
		return { action: 'addRedirect', success: true };
	},

	addRedirects: async (event) => {
		const { d1, site, form } = await managerContext(event);
		const status: RedirectStatus = Number(form.get('status')) === 302 ? 302 : 301;
		let lines: unknown;
		try {
			lines = JSON.parse(String(form.get('lines') ?? '[]'));
		} catch {
			return fail(400, { action: 'addRedirects', message: m.common_invalid_request() });
		}
		if (!Array.isArray(lines) || lines.length === 0 || lines.length > MAX_BULK_LINES) {
			return fail(400, { action: 'addRedirects', message: m.common_invalid_request() });
		}
		const livePaths = new Set((await siteLivePages(d1, site)).map((entry) => entry.path));
		let added = 0;
		const refused: Array<{ from: string; message: string }> = [];
		for (const line of lines as Array<{ from?: unknown; to?: unknown }>) {
			const rawFrom = String(line?.from ?? '');
			try {
				const { from, to } = validateRedirect(rawFrom, String(line?.to ?? ''));
				if (livePaths.has(from)) throw new Error(m.seo_err_shadowed());
				await saveRedirect(d1, { siteId: site.id, from, to, status, source: 'manual' });
				added += 1;
			} catch (cause) {
				refused.push({ from: rawFrom, message: cause instanceof Error ? cause.message : m.seo_redirect_refused() });
			}
		}
		return { action: 'addRedirects', success: true, added, refused };
	},

	fixRedirect: async (event) => {
		const { d1, site, form } = await managerContext(event);
		const id = String(form.get('id') ?? '');
		const code = String(form.get('code') ?? '') as RedirectIssueCode;
		const [rows, livePages, target] = await Promise.all([listRedirects(d1, site.id), siteLivePages(d1, site), getRedirect(d1, site.id, id)]);
		const fix = target ? fixFor(id, code, rows, livePages.map((entry) => entry.path)) : null;
		if (!target || !fix) return fail(409, { action: 'fixRedirect', message: m.seo_fix_stale() });
		if (fix.kind === 'delete') {
			await deleteRedirect(d1, site.id, id);
			return { action: 'fixRedirect', success: true, deleted: target };
		}
		try {
			const { to } = validateRedirect(target.from_path, fix.to);
			await saveRedirect(d1, { siteId: site.id, from: target.from_path, to, status: target.status_code, source: target.source });
		} catch (cause) {
			return fail(400, { action: 'fixRedirect', message: cause instanceof Error ? cause.message : m.seo_redirect_refused() });
		}
		return { action: 'fixRedirect', success: true };
	},

	deleteRedirect: async (event) => {
		const { d1, site, form } = await managerContext(event);
		const id = String(form.get('id') ?? '');
		if (!id) return fail(400, { action: 'deleteRedirect', message: m.common_invalid_request() });
		const deleted = await deleteRedirect(d1, site.id, id);
		return { action: 'deleteRedirect', success: true, deleted };
	},

	restoreRedirect: async (event) => {
		const { d1, site, form } = await managerContext(event);
		let redirect: Redirect;
		try {
			redirect = JSON.parse(String(form.get('redirect') ?? '')) as Redirect;
		} catch {
			return fail(400, { action: 'restoreRedirect', message: m.common_invalid_request() });
		}
		const isoOrNull = (value: unknown) => (typeof value === 'string' && !Number.isNaN(Date.parse(value)) ? new Date(value).toISOString() : null);
		if (typeof redirect?.id !== 'string' || !redirect.id || redirect.id.length > 64) {
			return fail(400, { action: 'restoreRedirect', message: m.common_invalid_request() });
		}
		try {
			// Une page publiée depuis la suppression occupe peut-être l'adresse : la redirection ne servirait plus.
			const { from } = validateRedirect(redirect.from_path, redirect.to_path);
			const livePaths = new Set((await siteLivePages(d1, site)).map((entry) => entry.path));
			if (livePaths.has(from)) throw new Error(m.seo_err_shadowed());
			const restored = await restoreRedirect(d1, site.id, {
				...redirect,
				last_hit_at: isoOrNull(redirect.last_hit_at),
				created_at: isoOrNull(redirect.created_at) ?? new Date().toISOString()
			});
			if (!restored) return fail(409, { action: 'restoreRedirect', message: m.seo_restore_taken() });
		} catch (cause) {
			return fail(400, { action: 'restoreRedirect', message: cause instanceof Error ? cause.message : m.seo_redirect_refused() });
		}
		return { action: 'restoreRedirect', success: true };
	},

	dismissNotFound: async (event) => {
		const { d1, site, form } = await managerContext(event);
		const path = String(form.get('path') ?? '');
		if (!path) return fail(400, { action: 'dismissNotFound', message: m.common_invalid_request() });
		await dismissNotFound(d1, site.id, path);
		return { action: 'dismissNotFound', success: true };
	},

	setIndexNow: async (event) => {
		const { d1, site, form } = await managerContext(event);
		await setIndexNowEnabled(d1, site.id, form.get('enabled') === '1');
		return { action: 'setIndexNow', success: true };
	},

	submitAll: async (event) => {
		const { d1, site } = await managerContext(event);
		const db = getServerDb();
		const [pages, artworks, posts] = await Promise.all([
			db.getPages(site.id),
			sitePublishedArtworks(db, site),
			publishedPostEntries(d1, site.id)
		]);
		const paths = siteSitemapEntries(pages, extensionSitemapEntries(site.extensions, artworks), posts).map((entry) => entry.path);
		const status = await submitToIndexNow(d1, site.id, siteOrigin(site, event.url.origin), paths);
		if (status === null) {
			return fail(400, {
				action: 'submitAll',
				message: m.seo_indexnow_failed()
			});
		}
		return { action: 'submitAll', success: true, status, count: paths.length };
	}
};
