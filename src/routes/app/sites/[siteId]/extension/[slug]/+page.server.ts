/**
 * LIGHTFRAME — Coque d'affichage plein écran pour une extension satellite (`/admin/extension/<slug>`).
 * Charge le Worker satellite dans un cadre même-origine (`?lf_embed=1`) sous la barre haute
 * style Website Builder (avec onglets structurés `content`, `catalog`, `visual`, `engine` si déclarés,
 * bouton d'aperçu public en haut à droite, panneau Code Couche B1 pour les admins, et panneau IA).
 */
import { error } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';
import { getServerD1 } from '#lib/db/server.js';
import { findLinkedScreenBySlug } from '#lib/extensions/linked-screens.js';
import {
	getExtensionCodeRepo,
	listExtensionCodeDrafts,
	type ExtensionCodeDraft,
	type ExtensionCodeRepoConfig
} from '#lib/server/extensions/code-repos.js';
import { roleAtLeast } from '#lib/utils/site-roles.js';
import { m } from '#lib/paraglide/messages.js';

function appendEmbedQuery(path: string): string {
	const hashIdx = path.indexOf('#');
	const base = hashIdx === -1 ? path : path.slice(0, hashIdx);
	const hash = hashIdx === -1 ? '' : path.slice(hashIdx);
	if (/[?&]lf_embed=/.test(base)) return path;
	const sep = base.includes('?') ? '&' : '?';
	return `${base}${sep}lf_embed=1${hash}`;
}

export const load: PageServerLoad = async ({ parent, params, url }) => {
	const { linkedScreens, siteRole } = await parent();
	const screen = findLinkedScreenBySlug(linkedScreens, params.slug);
	if (!screen) {
		throw error(404, m.common_invalid_request());
	}

	const sections = screen.sections ?? [];
	const requestedSection = url.searchParams.get('section')?.trim() ?? '';
	const activeSection =
		sections.length > 0
			? sections.find((sec) => sec.path === requestedSection || sec.kind === requestedSection) ?? sections[0]
			: null;
	const targetPath = activeSection?.path ?? screen.path;

	const canManageCode = Boolean(siteRole && roleAtLeast(siteRole, 'admin'));
	const codeExtensionKey = screen.extensionId ?? params.slug;
	let codeRepo: ExtensionCodeRepoConfig | null = null;
	let codeDrafts: ExtensionCodeDraft[] = [];

	if (canManageCode) {
		const d1 = getServerD1();
		if (d1) {
			codeRepo = await getExtensionCodeRepo(d1, params.siteId, codeExtensionKey);
			if (codeRepo) {
				codeDrafts = await listExtensionCodeDrafts(d1, params.siteId, codeRepo.extensionKey, 15);
			}
		}
	}

	return {
		screen,
		slug: params.slug,
		sections,
		activeSectionPath: activeSection?.path ?? null,
		embedSrc: appendEmbedQuery(targetPath),
		directHref: targetPath,
		publicPreviewHref: screen.publicPreviewPath ?? null,
		canManageCode,
		codeExtensionKey,
		codeRepo,
		codeDrafts
	};
};
