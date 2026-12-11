/**
 * LIGHTFRAME - Traductions du site : moteur, consommation de l'offre gratuite, avancement par
 * contenu et par langue. Les éditeurs relisent et corrigent ; seuls les administrateurs règlent
 * le moteur.
 */
import { fail } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { getServerD1 } from '#lib/db/server.js';
import { getEnvString, getWorkersAiBinding } from '#lib/server/platform.js';
import { listOwners, ownerProgress, type LangProgress } from '#lib/server/content-i18n/admin.js';
import { providerChoice, providerFor, requestSiteTranslation, translatesInBrowser, translationContext } from '#lib/server/content-i18n/context.js';
import { runQueue } from '#lib/server/content-i18n/engine.js';
import { getTranslationSettings, saveTranslationSettings, TranslationSettingsError } from '#lib/server/content-i18n/settings.js';
import { listQueue, usageOf } from '#lib/server/content-i18n/store.js';
import { requireSiteAccess } from '#lib/server/site-access.js';
import { m } from '#lib/paraglide/messages.js';
import { roleAtLeast } from '#lib/utils/site-roles.js';
import { resolveSiteSettings } from '#lib/utils/site-settings.js';

const SETTINGS_ERRORS: Record<TranslationSettingsError['code'], () => string> = {
	provider: m.tr_err_provider,
	email: m.tr_err_email,
	google_key: m.tr_err_google_key
};

export const load: PageServerLoad = async (event) => {
	const { site, role } = await requireSiteAccess(event, event.params.siteId, 'editor');
	const db = getServerD1();
	const settings = resolveSiteSettings(site.settings);
	if (!db) return { available: false as const, languages: settings.languages, main: settings.language };

	const [translation, choice, provider, queue, owners] = await Promise.all([
		getTranslationSettings(db, site.id),
		providerChoice(site.id),
		providerFor(site.id).catch(() => null),
		listQueue(db, site.id, 500),
		listOwners(db, site.id, site.name)
	]);
	const now = new Date();
	const usage = provider ? { used: await usageOf(db, provider.scope, provider.period(now)), cap: provider.cap, period: provider.id === 'google' ? ('month' as const) : ('day' as const) } : null;
	const rows: Array<{ type: string; id: string; label: string; progress: Record<string, LangProgress>; excluded: boolean; queued: boolean }> = [];
	for (const owner of owners) {
		const found = await ownerProgress(db, { siteId: site.id, type: owner.type, id: owner.id }, settings.languages);
		if (!found || found.segments.length === 0) continue;
		rows.push({
			...owner,
			progress: found.progress,
			excluded: translation.excluded.includes(`${owner.type}:${owner.id}`),
			queued: queue.some((entry) => entry.type === owner.type && entry.id === owner.id)
		});
	}
	return {
		available: true as const,
		canConfigure: roleAtLeast(role, 'admin'),
		languages: settings.languages,
		main: settings.language,
		settings: translation,
		engine: choice,
		hasWorkersAi: Boolean(getWorkersAiBinding()),
		usage,
		queue: { waiting: queue.length, failed: queue.filter((entry) => entry.lastError).map((entry) => ({ type: entry.type, id: entry.id, error: entry.lastError })) },
		rows
	};
};

export const actions: Actions = {
	settings: async (event) => {
		const { site } = await requireSiteAccess(event, event.params.siteId, 'admin');
		const db = getServerD1();
		const secret = getEnvString('BETTER_AUTH_SECRET');
		if (!db || !secret) return fail(503, { action: 'settings' as const, error: m.common_db_unavailable() });
		const form = await event.request.formData();
		const current = await getTranslationSettings(db, site.id);
		try {
			await saveTranslationSettings(
				db,
				site.id,
				{
					provider: String(form.get('provider') ?? ''),
					googleKey: String(form.get('googleKey') ?? ''),
					removeGoogleKey: form.get('removeGoogleKey') === 'on',
					myMemoryEmail: String(form.get('myMemoryEmail') ?? ''),
					excluded: current.excluded
				},
				secret
			);
		} catch (cause) {
			if (cause instanceof TranslationSettingsError) return fail(400, { action: 'settings' as const, error: SETTINGS_ERRORS[cause.code]() });
			throw cause;
		}
		return { action: 'settings' as const, saved: true };
	},

	/** Exclut un contenu de la traduction automatique, ou l'y remet. */
	exclude: async (event) => {
		const { site } = await requireSiteAccess(event, event.params.siteId, 'admin');
		const db = getServerD1();
		const secret = getEnvString('BETTER_AUTH_SECRET');
		if (!db || !secret) return fail(503, { action: 'exclude' as const, error: m.common_db_unavailable() });
		const form = await event.request.formData();
		const target = String(form.get('owner') ?? '');
		if (!/^(page|post):[\w-]+$/.test(target)) return fail(400, { action: 'exclude' as const, error: m.common_invalid_request() });
		const current = await getTranslationSettings(db, site.id);
		const excluded = form.get('excluded') === 'true' ? [...current.excluded, target] : current.excluded.filter((entry) => entry !== target);
		await saveTranslationSettings(db, site.id, { provider: current.provider, googleKey: '', removeGoogleKey: false, myMemoryEmail: current.myMemoryEmail, excluded }, secret);
		return { action: 'exclude' as const, saved: true };
	},

	/** Traduit tout de suite ce qui attend, dans la limite de l'offre gratuite du jour. */
	run: async (event) => {
		const { site } = await requireSiteAccess(event, event.params.siteId, 'editor');
		const ctx = translationContext();
		if (!ctx) return fail(503, { action: 'run' as const, error: m.common_db_unavailable() });
		// Lingojet traduit dans le navigateur, par ses propres routes : rien à lancer ici.
		if (await translatesInBrowser(site.id)) return fail(409, { action: 'run' as const, error: m.common_invalid_request() });
		const report = await runQueue(ctx, { deadline: Date.now() + 25_000 }, site.id);
		return { action: 'run' as const, report };
	},

	/** Remet tout le contenu en ligne en file : après un changement de moteur, par exemple. */
	all: async (event) => {
		const { site } = await requireSiteAccess(event, event.params.siteId, 'admin');
		await requestSiteTranslation(site.id);
		return { action: 'all' as const, saved: true };
	}
};
