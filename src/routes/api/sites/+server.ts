/**
 * LIGHTFRAME — API sites (création, self-host D1)
 * POST /api/sites  { name, slug, language?, global_styles? }  → crée le site et sa page d'accueil,
 * écrite dans la langue du site (par défaut celle du compte, sinon le français).
 */

import { error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { getServerDb, hasD1 } from '#lib/db/server.js';
import type { GlobalStyles } from '#lib/types/index.js';
import { m } from '#lib/paraglide/messages.js';
import { getLocale } from '#lib/i18n.js';
import { publicText } from '#lib/content-i18n/public-text.js';
import { isSiteLanguage, type SiteLanguage } from '#lib/utils/site-settings.js';

function slugify(input: string): string {
	return (
		input
			.trim()
			.toLowerCase()
			.normalize('NFD')
			.replace(/\p{M}/gu, '')
			.replace(/[^a-z0-9\s-]/g, '')
			.replace(/\s+/g, '-')
			.replace(/-+/g, '-')
			.replace(/^-|-$/g, '') || 'site'
	);
}

export const POST: RequestHandler = async ({ request, locals }) => {
	const user = (locals as { user?: { id?: string } }).user;
	if (!user?.id) throw error(401, m.api_unauthenticated());
	if (!hasD1()) throw error(503, m.common_db_unavailable());

	const body = (await request.json().catch(() => ({}))) as {
		name?: string;
		slug?: string;
		language?: string;
		global_styles?: GlobalStyles;
	};
	const name = body.name?.trim();
	if (!name) throw error(400, m.setup_err_name());
	const slug = (body.slug?.trim() || slugify(name)).toLowerCase();
	if (body.language !== undefined && !isSiteLanguage(body.language)) throw error(400, m.set_err_language());
	const accountLocale = getLocale();
	const language: SiteLanguage = body.language ?? (isSiteLanguage(accountLocale) ? accountLocale : 'fr');

	const db = getServerDb();

	if (!(await db.isSlugAvailable(slug))) {
		throw error(409, m.api_slug_taken());
	}

	const created = await db.createSite({
		user_id: user.id,
		name,
		slug,
		global_styles: body.global_styles ?? {}
	});

	// Self-host mono-site : le site est publié dès la création pour être servi à la racine.
	// Un nouveau site reste masqué aux moteurs de recherche jusqu'à sa mise en ligne (Réglages > État du site).
	const site = await db.updateSite(created.id, { is_published: true, seo_defaults: { noindex: true }, settings: { language } });

	await db.createPage({
		site_id: site.id,
		title: publicText(language, 'home'),
		slug: '',
		is_homepage: true,
		status: 'published',
		content: {
			blocks: [
				{
					id: crypto.randomUUID(),
					component: 'HeroPremium',
					props: {
						label: name,
						title: publicText(language, 'seedHeroTitle'),
						subtitle: publicText(language, 'seedHeroSubtitle'),
						align: 'left',
						backgroundImage: '',
						ctaText: publicText(language, 'discover'),
						ctaLink: '#'
					},
					styles: {}
				}
			]
		}
	});

	return Response.json(site);
};
