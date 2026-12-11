/**
 * LIGHTFRAME — API de clonage de site pilotée étape par étape par le navigateur.
 * POST /api/sites/:siteId/clone
 *
 * Actions :
 * - `scan`         : point de restauration + lecture du site source (pages, menus, styles)
 * - `apply-look`   : applique les couleurs, polices et arrondis en brouillon
 * - `clone-page`   : mode IA cloud BYOK (lit la page, importe les images, génère les blocs, enregistre en brouillon)
 * - `prepare-page` : mode IA locale (lit la page, importe les images, renvoie le prompt pour le LLM local du navigateur)
 * - `save-page`    : mode IA locale (valide/assainit la sortie du LLM local côté serveur, enregistre en brouillon)
 * - `apply-menus`  : crée/met à jour les menus `primary` et `footer` en brouillon
 */

import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { isAiKeyProvider } from '#lib/ai/models.js';
import { getServerD1, hasD1 } from '#lib/db/server.js';
import { getDecryptedProviderKey, getSiteAiSettings } from '#lib/server/ai-chat/settings.js';
import { checkpointBefore } from '#lib/server/backup/before-change.js';
import { getEnvString } from '#lib/server/platform.js';
import { requireSiteAccess } from '#lib/server/site-access.js';
import {
	applyClonedSiteLook,
	applyClonedSiteMenus,
	buildClonePagePrompt,
	generateClonedPageBlocksWithCloudAi,
	importPageImages,
	parseAndSanitizeClonedBlocks,
	readSourcePage,
	saveClonedPage,
	scanSourceSite,
	type CloudCloneRuntime
} from '#lib/server/site-clone.js';
import type { SiteLook } from '#lib/server/site-look.js';
import type { OutlineLink, PageOutline } from '#lib/server/site-reader.js';
import { resolveSiteSettings } from '#lib/utils/site-settings.js';
import { m } from '#lib/paraglide/messages.js';

function readFriendlyError(cause: unknown, fallback: string): string {
	if (cause instanceof TypeError) {
		if (cause.message === 'invalid_url') return m.clone_err_invalid_url();
		return cause.message;
	}
	if (cause instanceof DOMException && cause.name === 'TimeoutError') {
		return m.clone_err_timeout();
	}
	if (cause instanceof Error && cause.message) return cause.message;
	return fallback;
}

async function requireCloudByokRuntime(siteId: string): Promise<CloudCloneRuntime> {
	const db = getServerD1();
	if (!db) throw error(503, m.common_no_db());
	const settings = await getSiteAiSettings(db, siteId);
	if (!isAiKeyProvider(settings.provider) || !settings.keys[settings.provider].hasKey) {
		throw error(400, m.clone_err_no_ai());
	}
	const instanceSecret = getEnvString('BETTER_AUTH_SECRET');
	const apiKey = await getDecryptedProviderKey(db, siteId, settings.provider, instanceSecret);
	if (!apiKey) {
		throw error(400, m.clone_err_no_ai());
	}
	return {
		provider: settings.provider,
		model: settings.model,
		apiKey
	};
}

export const POST: RequestHandler = async ({ params, request, locals }) => {
	if (!hasD1()) throw error(503, m.common_no_db());
	const { site, userId } = await requireSiteAccess({ locals }, params.siteId, 'admin');

	const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
	if (!body || typeof body.action !== 'string') {
		throw error(400, m.common_invalid_request());
	}

	const siteLanguage = resolveSiteSettings(site.settings).language;

	if (body.action === 'scan') {
		const url = typeof body.url === 'string' ? body.url : '';
		const maxPages = typeof body.maxPages === 'number' ? body.maxPages : 20;
		await checkpointBefore(params.siteId, 'import', userId);
		try {
			const scanned = await scanSourceSite(url, maxPages);
			return json(scanned);
		} catch (cause) {
			throw error(400, readFriendlyError(cause, m.clone_err_scan_failed()));
		}
	}

	if (body.action === 'apply-look') {
		const look = body.look as SiteLook | undefined;
		if (!look || typeof look !== 'object') throw error(400, m.common_invalid_request());
		const result = await applyClonedSiteLook(params.siteId, look);
		return json(result);
	}

	if (body.action === 'clone-page') {
		const url = typeof body.url === 'string' ? body.url : '';
		const slug = typeof body.slug === 'string' ? body.slug : '';
		const isHomepage = body.isHomepage === true;
		const siteTitle = typeof body.siteTitle === 'string' ? body.siteTitle : '';
		if (!url) throw error(400, m.common_invalid_request());

		const runtime = await requireCloudByokRuntime(params.siteId);
		let read;
		try {
			read = await readSourcePage(url);
		} catch (cause) {
			throw error(400, readFriendlyError(cause, m.clone_err_page_failed()));
		}

		if (read.outline.content.length === 0 && !read.outline.title) {
			return json({
				skipped: true,
				empty: true,
				reason: m.clone_err_empty_page()
			});
		}

		const { imageMap, importedCount } = await importPageImages(params.siteId, read.images);
		const prompt = buildClonePagePrompt({
			outline: read.outline,
			imageMap,
			extensions: site.extensions,
			siteLanguage,
			siteTitle,
			isHomepage
		});

		let generated;
		try {
			generated = await generateClonedPageBlocksWithCloudAi(
				runtime,
				prompt,
				read.outline,
				imageMap,
				site.extensions
			);
		} catch (cause) {
			throw error(502, readFriendlyError(cause, m.clone_err_ai_failed()));
		}

		const oldPath = (() => {
			try {
				return new URL(url).pathname;
			} catch {
				return '/';
			}
		})();

		const saved = await saveClonedPage(params.siteId, {
			title: generated.title,
			slug,
			isHomepage,
			description: generated.description,
			blocks: generated.blocks,
			oldPath
		});

		return json({
			skipped: false,
			empty: read.outline.content.length === 0,
			pageId: saved.pageId,
			slug: saved.slug,
			title: generated.title,
			action: saved.action,
			blocksCount: generated.blocks.length,
			imagesImported: importedCount,
			fallbackUsed: generated.fallbackUsed,
			inputTokens: generated.inputTokens,
			outputTokens: generated.outputTokens
		});
	}

	if (body.action === 'prepare-page') {
		const url = typeof body.url === 'string' ? body.url : '';
		const isHomepage = body.isHomepage === true;
		const siteTitle = typeof body.siteTitle === 'string' ? body.siteTitle : '';
		if (!url) throw error(400, m.common_invalid_request());

		let read;
		try {
			read = await readSourcePage(url);
		} catch (cause) {
			throw error(400, readFriendlyError(cause, m.clone_err_page_failed()));
		}

		if (read.outline.content.length === 0 && !read.outline.title) {
			return json({
				skipped: true,
				empty: true,
				reason: m.clone_err_empty_page()
			});
		}

		const { imageMap, importedCount } = await importPageImages(params.siteId, read.images);
		const prompt = buildClonePagePrompt({
			outline: read.outline,
			imageMap,
			extensions: site.extensions,
			siteLanguage,
			siteTitle,
			isHomepage
		});

		return json({
			skipped: false,
			empty: read.outline.content.length === 0,
			outline: read.outline,
			imageMap,
			imagesImported: importedCount,
			systemPrompt: prompt.system,
			userPrompt: prompt.user
		});
	}

	if (body.action === 'save-page') {
		const url = typeof body.url === 'string' ? body.url : '';
		const slug = typeof body.slug === 'string' ? body.slug : '';
		const isHomepage = body.isHomepage === true;
		const rawAiText = typeof body.rawAiText === 'string' ? body.rawAiText : '';
		const outline = body.outline as PageOutline | undefined;
		const imageMap = (body.imageMap ?? {}) as Record<string, string>;
		if (!url || !outline || typeof outline !== 'object') {
			throw error(400, m.common_invalid_request());
		}

		const parsed = parseAndSanitizeClonedBlocks(rawAiText, outline, imageMap, site.extensions);
		const oldPath = (() => {
			try {
				return new URL(url).pathname;
			} catch {
				return '/';
			}
		})();

		const saved = await saveClonedPage(params.siteId, {
			title: parsed.title,
			slug,
			isHomepage,
			description: parsed.description,
			blocks: parsed.blocks,
			oldPath
		});

		return json({
			pageId: saved.pageId,
			slug: saved.slug,
			title: parsed.title,
			action: saved.action,
			blocksCount: parsed.blocks.length,
			fallbackUsed: parsed.fallbackUsed
		});
	}

	if (body.action === 'apply-menus') {
		const homeUrl = typeof body.homeUrl === 'string' ? body.homeUrl : '';
		const menu = Array.isArray(body.menu) ? (body.menu as OutlineLink[]) : [];
		const footerLinks = Array.isArray(body.footerLinks) ? (body.footerLinks as OutlineLink[]) : [];
		const slugByPath =
			body.slugByPath && typeof body.slugByPath === 'object' ? (body.slugByPath as Record<string, string>) : {};
		if (!homeUrl) throw error(400, m.common_invalid_request());
		const result = await applyClonedSiteMenus(params.siteId, homeUrl, menu, footerLinks, slugByPath);
		return json(result);
	}

	throw error(400, m.common_invalid_request());
};
