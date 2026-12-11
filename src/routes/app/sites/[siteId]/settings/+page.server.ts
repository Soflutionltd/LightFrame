import { clearSiteAutoLangCache } from '#lib/server/content-i18n/auto-detect.js';
import { requestSiteTranslation, requestTranslation } from '#lib/server/content-i18n/context.js';
import { error, fail } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { getServerDb, hasD1 } from '#lib/db/server.js';
import { m } from '#lib/paraglide/messages.js';
import { requireSiteAccess } from '#lib/server/site-access.js';
import { injectLanguageSwitcherIntoHeader } from '#lib/utils/header-language-switcher.js';
import { parseSiteSettings, resolveSiteSettings } from '#lib/utils/site-settings.js';

const NAME_MAX = 80;

/** Pages proposées comme accueil : publiées, hors gabarits techniques (`_templates/…`). */
function homepageCandidates(pages: Awaited<ReturnType<ReturnType<typeof getServerDb>['getPages']>>) {
	return pages
		.filter((page) => page.status === 'published' && !page.slug.replace(/^\/+/, '').startsWith('_'))
		.map((page) => ({ id: page.id, title: page.title, isHomepage: page.is_homepage }));
}

/** Image choisie dans la médiathèque (chemin du site) ou adresse https ; vide = aucune. */
function imageUrl(value: FormDataEntryValue | null, label: string): string {
	const url = String(value ?? '').trim();
	if (!url) return '';
	if (url.startsWith('/') && !url.startsWith('//')) return url;
	if (URL.canParse(url) && new URL(url).protocol === 'https:') return url;
	throw new Error(m.set_err_image({ label }));
}

export const load: PageServerLoad = async ({ params, locals }) => {
	if (!hasD1()) throw error(503, m.set_err_needs_d1());
	const { site } = await requireSiteAccess({ locals }, params.siteId, 'admin');
	const pages = homepageCandidates(await getServerDb().getPages(site.id));
	return {
		name: site.name,
		faviconUrl: site.favicon_url ?? '',
		settings: resolveSiteSettings(site.settings),
		seo: {
			title: site.seo_defaults?.title ?? '',
			description: site.seo_defaults?.description ?? '',
			image: site.seo_defaults?.image ?? '',
			disallowAiTraining: site.seo_defaults?.disallowAiTraining === true,
			noindex: site.seo_defaults?.noindex === true
		},
		pages,
		homepageId: pages.find((page) => page.isHomepage)?.id ?? ''
	};
};

export const actions: Actions = {
	save: async ({ params, request, locals }) => {
		const { site } = await requireSiteAccess({ locals }, params.siteId, 'admin');
		const form = await request.formData();
		const db = getServerDb();
		try {
			const name = String(form.get('name') ?? '').trim();
			if (!name) throw new Error(m.set_err_name_required());
			if (name.length > NAME_MAX) throw new Error(m.set_err_name_long({ max: NAME_MAX }));

			const homepageId = String(form.get('homepageId') ?? '');
			const pages = homepageCandidates(await db.getPages(site.id));
			const homepage = pages.find((page) => page.id === homepageId);
			if (homepageId && !homepage) throw new Error(m.set_err_homepage());

			const previousSettings = resolveSiteSettings(site.settings);
			const settings = parseSiteSettings(form);
			const added = settings.languages.filter((lang) => !previousSettings.languages.includes(lang));
			await db.updateSite(site.id, {
				name,
				favicon_url: imageUrl(form.get('faviconUrl'), m.set_icon()),
				// Le formulaire ne porte pas tous les réglages (logo, réseaux sociaux…) : ceux qu'il n'a pas restent.
				settings: { ...site.settings, ...settings },
				seo_defaults: {
					title: String(form.get('seoTitle') ?? '').trim(),
					description: String(form.get('seoDescription') ?? '').trim(),
					image: imageUrl(form.get('seoImage'), m.set_share_image()),
					disallowAiTraining: form.get('disallowAiTraining') === 'on',
					// L'état du site se change par son propre bouton (action `status`), pas par ce formulaire.
					noindex: site.seo_defaults?.noindex === true
				}
			});
			clearSiteAutoLangCache();
			if (homepage && !homepage.isHomepage) await db.updatePage(homepage.id, { is_homepage: true });

			// Si le site active la traduction et possède un header FSE personnalisé, y placer un
			// sélecteur de langue par défaut (déplaçable et personnalisable ensuite dans l'éditeur).
			if (settings.translationEnabled) {
				const headerPart = await db.getTemplatePart(site.id, 'header');
				if (headerPart && headerPart.content?.blocks?.length) {
					const { blocks, inserted } = injectLanguageSwitcherIntoHeader(headerPart.content.blocks);
					if (inserted) {
						await db.upsertTemplatePart(
							site.id,
							'header',
							{ ...headerPart.content, blocks },
							{ title: headerPart.title, publish: headerPart.status === 'published' }
						);
					}
				}
			}

			// Nouvelle langue : tout le contenu en ligne part en traduction ; sinon slogan et référencement.
			if (added.length > 0) await requestSiteTranslation(site.id);
			else await requestTranslation([{ siteId: site.id, type: 'site', id: site.id }], { now: true });
		} catch (err) {
			return fail(400, { message: err instanceof Error ? err.message : String(err) });
		}
		return { saved: true };
	},

	/** Met le site en ligne (référençable) ou le repasse en préparation (noindex partout). */
	status: async ({ params, request, locals }) => {
		const { site } = await requireSiteAccess({ locals }, params.siteId, 'admin');
		const live = (await request.formData()).get('live');
		if (live !== 'true' && live !== 'false') return fail(400, { message: m.set_err_status() });
		await getServerDb().updateSite(site.id, {
			seo_defaults: { ...site.seo_defaults, noindex: live === 'false' }
		});
		return { status: live === 'true' ? ('live' as const) : ('staging' as const) };
	}
};
