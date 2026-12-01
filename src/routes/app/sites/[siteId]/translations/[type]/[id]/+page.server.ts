/**
 * LIGHTFRAME - Traduction d'un contenu dans une langue : texte d'origine en regard, corrections à
 * la main, validation de la traduction automatique, adresse traduite.
 */
import { error, fail, redirect, type RequestEvent } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { getServerD1 } from '#lib/db/server.js';
import { approveAll, ownerDetail, saveHumanSlug, saveHumanTranslations, TranslationEditError } from '#lib/server/content-i18n/admin.js';
import { requestTranslation } from '#lib/server/content-i18n/context.js';
import { listOwners } from '#lib/server/content-i18n/admin.js';
import type { Owner, OwnerType } from '#lib/server/content-i18n/store.js';
import { requireSiteAccess } from '#lib/server/site-access.js';
import { m } from '#lib/paraglide/messages.js';
import { resolveSiteSettings } from '#lib/utils/site-settings.js';

const TYPES: readonly OwnerType[] = ['page', 'post', 'menu', 'site'];

const EDIT_ERRORS: Record<TranslationEditError['code'], () => string> = {
	unknown_text: m.tr_err_unknown,
	marks: m.tr_err_marks,
	slug_invalid: m.tr_err_slug_invalid,
	slug_taken: m.tr_err_slug_taken
};

function ownerOf(params: { siteId: string; type: string; id: string }): Owner {
	if (!(TYPES as readonly string[]).includes(params.type)) throw error(404, m.common_page_not_found());
	return { siteId: params.siteId, type: params.type as OwnerType, id: params.id };
}

async function context(event: Pick<RequestEvent, 'locals'> & { params: { siteId: string; type: string; id: string } }) {
	const { site } = await requireSiteAccess(event, event.params.siteId, 'editor');
	const db = getServerD1();
	if (!db) throw error(503, m.common_db_unavailable());
	const owner = ownerOf({ ...event.params, siteId: site.id });
	const languages = resolveSiteSettings(site.settings).languages;
	return { site, db, owner, languages };
}

export const load: PageServerLoad = async (event) => {
	const { site, db, owner, languages } = await context(event);
	if (languages.length === 0) throw redirect(303, event.url.pathname.replace(/\/[^/]+\/[^/]+\/?$/, ''));
	const requested = event.url.searchParams.get('lang') ?? '';
	const lang = (languages as string[]).includes(requested) ? requested : languages[0];
	const detail = await ownerDetail(db, owner, lang);
	if (!detail) throw error(404, m.common_page_not_found());
	const label = (await listOwners(db, site.id, site.name)).find((entry) => entry.type === owner.type && entry.id === owner.id)?.label ?? '';
	return { owner: { type: owner.type, id: owner.id, label }, lang, languages, main: resolveSiteSettings(site.settings).language, ...detail };
};

function langOf(form: FormData, languages: string[]): string {
	const lang = String(form.get('lang') ?? '');
	if (!languages.includes(lang)) throw error(400, m.common_invalid_request());
	return lang;
}

export const actions: Actions = {
	save: async (event) => {
		const { db, owner, languages } = await context(event);
		const form = await event.request.formData();
		const lang = langOf(form, languages);
		const values: Record<string, string> = {};
		for (const [name, value] of form.entries()) {
			if (name.startsWith('t:') && typeof value === 'string') values[name.slice(2)] = value;
		}
		try {
			await saveHumanTranslations(db, owner, lang, values);
			const slug = form.get('slug');
			if (typeof slug === 'string' && slug.trim() && (owner.type === 'page' || owner.type === 'post')) {
				await saveHumanSlug(db, { ...owner, type: owner.type }, lang, slug);
			}
		} catch (cause) {
			if (cause instanceof TranslationEditError) return fail(400, { action: 'save' as const, error: EDIT_ERRORS[cause.code]() });
			throw cause;
		}
		// Textes rendus à la machine : ils repartent en traduction.
		await requestTranslation([owner], { now: true });
		return { action: 'save' as const, saved: true };
	},

	approve: async (event) => {
		const { db, owner, languages } = await context(event);
		const lang = langOf(await event.request.formData(), languages);
		await approveAll(db, owner, lang);
		return { action: 'approve' as const, saved: true };
	},

	/** Rend toutes les traductions de la machine de cette langue : elles seront refaites. */
	retranslate: async (event) => {
		const { db, owner, languages } = await context(event);
		const lang = langOf(await event.request.formData(), languages);
		await db
			.prepare("DELETE FROM content_translations WHERE site_id = ?1 AND owner_type = ?2 AND owner_id = ?3 AND lang = ?4 AND origin = 'machine'")
			.bind(owner.siteId, owner.type, owner.id, lang)
			.run();
		await requestTranslation([owner], { now: true });
		return { action: 'retranslate' as const, saved: true };
	}
};
