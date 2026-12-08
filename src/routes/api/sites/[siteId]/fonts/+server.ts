/**
 * LIGHTFRAME — Bibliothèque de polices d'un site
 * GET    /api/sites/:siteId/fonts?q=&category=  → recherche dans le catalogue Fontsource
 * POST   /api/sites/:siteId/fonts { id }        → copie la police dans le stockage du site
 *                                                 et l'ajoute aux styles globaux (brouillon)
 * DELETE /api/sites/:siteId/fonts?id=           → retire une police inutilisée
 *
 * Les styles publiés gardent leurs polices jusqu'à la prochaine publication : les fichiers d'une
 * police retirée ne sont supprimés que si la version publiée ne s'en sert plus.
 */

import { env } from 'cloudflare:workers';
import { error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { getServerDb, hasR2 } from '#lib/db/server.js';
import { requireSiteAccess } from '#lib/server/site-access.js';
import {
	FONT_CATEGORIES,
	FONT_ID,
	FontLibraryError,
	MAX_INSTALLED_FONTS,
	deleteFontFiles,
	installFont,
	searchFonts,
	type FontLibraryErrorCode
} from '#lib/server/font-library.js';
import { primaryFamily } from '#lib/utils/fonts.js';
import type { GlobalStyles } from '#lib/types/index.js';
import { m } from '#lib/paraglide/messages.js';

const MESSAGES: Record<FontLibraryErrorCode, () => string> = {
	unknown: m.fonts_err_unknown,
	license: m.fonts_err_license,
	no_latin: m.fonts_err_no_latin,
	too_many_files: m.fonts_err_too_many_files,
	upstream: m.fonts_err_upstream
};

function refuse(err: unknown): never {
	if (err instanceof FontLibraryError) throw error(err.status, MESSAGES[err.code]());
	throw err;
}

function bucket(): R2Bucket {
	if (!hasR2() || !env.MEDIA_BUCKET) throw error(503, m.media_err_storage());
	return env.MEDIA_BUCKET;
}

export const GET: RequestHandler = async ({ params, url, locals }) => {
	await requireSiteAccess({ locals }, params.siteId, 'admin');
	const category = url.searchParams.get('category') ?? '';
	if (category && !(FONT_CATEGORIES as readonly string[]).includes(category)) throw error(400, m.fonts_err_unknown());
	try {
		return Response.json({ fonts: await searchFonts(url.searchParams.get('q') ?? '', category) });
	} catch (err) {
		refuse(err);
	}
};

export const POST: RequestHandler = async ({ params, request, locals }) => {
	const { site } = await requireSiteAccess({ locals }, params.siteId, 'admin');
	const storage = bucket();
	const body = (await request.json().catch(() => null)) as { id?: unknown } | null;
	const fontId = typeof body?.id === 'string' ? body.id : '';
	if (!FONT_ID.test(fontId)) throw error(400, m.fonts_err_unknown());

	const styles: GlobalStyles = site.global_styles ?? {};
	const others = (styles.installedFonts ?? []).filter((font) => font.id !== fontId);
	if (others.length >= MAX_INSTALLED_FONTS) throw error(422, m.fonts_err_limit({ max: MAX_INSTALLED_FONTS }));

	let font;
	try {
		font = await installFont(storage, params.siteId, fontId);
	} catch (err) {
		refuse(err);
	}
	const installedFonts = [...others, font];
	await getServerDb().updateSite(params.siteId, { global_styles: { ...styles, installedFonts } });
	return Response.json({ font, installedFonts });
};

export const DELETE: RequestHandler = async ({ params, url, locals }) => {
	const { site } = await requireSiteAccess({ locals }, params.siteId, 'admin');
	const storage = bucket();
	const fontId = url.searchParams.get('id') ?? '';
	const styles: GlobalStyles = site.global_styles ?? {};
	const font = (styles.installedFonts ?? []).find((candidate) => candidate.id === fontId);
	if (!font) throw error(404, m.fonts_err_unknown());

	const family = font.family.toLowerCase();
	const usedBy = (stacks: GlobalStyles['fonts']) =>
		[stacks?.heading, stacks?.body].some((stack) => stack && primaryFamily(stack) === family);
	if (usedBy(styles.fonts)) throw error(409, m.fonts_err_in_use({ family: font.family }));

	const installedFonts = (styles.installedFonts ?? []).filter((candidate) => candidate.id !== fontId);
	await getServerDb().updateSite(params.siteId, { global_styles: { ...styles, installedFonts } });
	// Le site publié s'en sert encore : ses fichiers restent jusqu'à ce qu'elle ne soit plus publiée.
	const published = site.published_global_styles;
	const stillPublished = published?.installedFonts?.some((candidate) => candidate.id === fontId) && usedBy(published.fonts);
	if (!stillPublished) await deleteFontFiles(storage, params.siteId, fontId);
	return Response.json({ installedFonts });
};
