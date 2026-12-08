/**
 * LIGHTFRAME — Coque d'affichage unifiée pour un écran relié / extension satellite.
 * Garde la barre latérale LightFrame et la barre IA flottante en bas tout en chargeant
 * le Worker satellite dans un cadre même-origine (`?lf_embed=1`).
 */
import { error } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';
import { activeLinkedScreens } from '#lib/extensions/linked-screens.js';
import { m } from '#lib/paraglide/messages.js';

function appendEmbedQuery(path: string): string {
	const hashIdx = path.indexOf('#');
	const base = hashIdx === -1 ? path : path.slice(0, hashIdx);
	const hash = hashIdx === -1 ? '' : path.slice(hashIdx);
	if (/[?&]lf_embed=/.test(base)) return path;
	const sep = base.includes('?') ? '&' : '?';
	return `${base}${sep}lf_embed=1${hash}`;
}

export const load: PageServerLoad = async ({ parent, url }) => {
	const { linkedScreens } = await parent();
	const requestedPath = url.searchParams.get('path') ?? '';
	const screen = activeLinkedScreens(linkedScreens).find((entry) => entry.path === requestedPath);
	if (!screen) {
		throw error(404, m.common_invalid_request());
	}

	return {
		screen,
		embedSrc: appendEmbedQuery(screen.path),
		directHref: screen.path
	};
};
