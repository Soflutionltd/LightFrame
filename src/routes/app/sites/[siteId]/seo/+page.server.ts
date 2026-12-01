/**
 * LIGHTFRAME — Référencement du site (admin) : vérification des pages, redirections,
 * adresses introuvables et IndexNow.
 */
import { error, fail } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { getServerD1, getServerDb } from '#lib/db/server.js';
import {
	deleteRedirect,
	dismissNotFound,
	listNotFound,
	listRedirects,
	pageUrlPath,
	publicArtworkPath,
	saveRedirect,
	validateRedirect,
	type RedirectStatus
} from '#lib/db/redirects.js';
import { indexNowState, setIndexNowEnabled, siteOrigin, submitToIndexNow } from '#lib/server/indexnow.js';
import { siteSitemapEntries } from '#lib/server/seo.js';
import { isSiteInstance } from '#lib/server/site-loader.js';
import { requireSiteAccess, roleAtLeast } from '#lib/server/site-access.js';
import { sitePublishedArtworks } from '#lib/server/extensions.js';
import { hasExtension } from '#lib/extensions/index.js';
import { m } from '#lib/paraglide/messages.js';

/** Au-delà, la vérification dans le navigateur deviendrait trop longue. */
const MAX_AUDITED = 200;

interface AuditTarget {
	path: string;
	label: string;
	kind: 'page' | 'artwork';
	editId: string;
}

export const load: PageServerLoad = async ({ params, locals, url }) => {
	const { site, role } = await requireSiteAccess({ locals }, params.siteId, 'author');
	const d1 = getServerD1();
	if (!d1) {
		return { available: false as const, canManage: false };
	}

	const db = getServerDb();
	const [pages, artworks, redirects, notFound, indexNow] = await Promise.all([
		db.getPages(site.id),
		hasExtension(site.extensions, 'gallery') ? db.getArtworks(site.id) : Promise.resolve([]),
		listRedirects(d1, site.id),
		listNotFound(d1, site.id),
		indexNowState(d1, site.id)
	]);

	const targets: AuditTarget[] = [];
	for (const page of pages) {
		const path = page.status === 'published' ? pageUrlPath(page) : null;
		if (path) targets.push({ path, label: page.title, kind: 'page', editId: page.id });
	}
	for (const artwork of artworks) {
		const path = publicArtworkPath(artwork);
		if (path) targets.push({ path, label: artwork.title, kind: 'artwork', editId: artwork.id });
	}

	const livePaths = new Set(targets.map((target) => target.path));

	return {
		available: true as const,
		canManage: roleAtLeast(role, 'editor'),
		auditable: isSiteInstance(),
		origin: siteOrigin(site, url.origin),
		targets: targets.slice(0, MAX_AUDITED),
		targetsTruncated: targets.length > MAX_AUDITED,
		redirects,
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
	addRedirect: async (event) => {
		const { d1, site, form } = await managerContext(event);
		const status = Number(form.get('status')) === 302 ? 302 : 301;
		try {
			const { from, to } = validateRedirect(String(form.get('from') ?? ''), String(form.get('to') ?? ''));
			await saveRedirect(d1, { siteId: site.id, from, to, status: status as RedirectStatus, source: 'manual' });
		} catch (cause) {
			return fail(400, {
				action: 'addRedirect',
				message: cause instanceof Error ? cause.message : m.seo_redirect_refused()
			});
		}
		return { action: 'addRedirect', success: true };
	},

	deleteRedirect: async (event) => {
		const { d1, site, form } = await managerContext(event);
		const id = String(form.get('id') ?? '');
		if (!id) return fail(400, { action: 'deleteRedirect', message: m.common_invalid_request() });
		await deleteRedirect(d1, site.id, id);
		return { action: 'deleteRedirect', success: true };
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
		const [pages, artworks] = await Promise.all([db.getPages(site.id), sitePublishedArtworks(db, site)]);
		const paths = siteSitemapEntries(pages, artworks).map((entry) => entry.path);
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
