/**
 * LIGHTFRAME — Contrôle d'accès aux sites (session admin).
 *
 * Toute route `/api/sites/:siteId/*`, `/api/pages/:pageId/*` et toute page
 * `/app/sites/:siteId/*` passe par ici : être connecté ne suffit pas, il faut
 * un rôle sur ce site (table `site_members`, migration 0009).
 *
 * Un assistant IA (serveur MCP) agit avec le rôle du compte, et seulement sur les sites qu'une
 * personne lui a ouverts (table `assistant_site_grants`, migration 0036).
 */

import { error } from '@sveltejs/kit';
import { getServerD1, getServerDb } from '#lib/db/server.js';
import { hasSiteGrant } from '#lib/server/mcp/site-grants.js';
import type { Page, Site } from '#lib/types/index.js';
import { SITE_ROLES, roleAtLeast, type SiteRole } from '#lib/utils/site-roles.js';

export { SITE_ROLES, roleAtLeast, type SiteRole };

function isSiteRole(value: unknown): value is SiteRole {
	return typeof value === 'string' && (SITE_ROLES as readonly string[]).includes(value);
}

interface AccessEvent {
	/** `assistant` : renseigné quand un assistant IA appelle, au nom de `user`, par le serveur MCP. */
	locals: { user?: unknown; assistant?: { clientId: string } };
}

export interface SiteAccess {
	userId: string;
	site: Site;
	role: SiteRole;
}

function requireUserId(locals: { user?: unknown }): string {
	const id = (locals.user as { id?: unknown } | undefined)?.id;
	if (typeof id !== 'string' || !id) throw error(401, 'Non authentifié');
	return id;
}

/**
 * Le compte connecté a-t-il un rôle sur ce site ? Sert au site public : seul un membre reçoit le
 * brouillon des pages (édition directe) ; un visiteur, même connecté, ne reçoit que le publié.
 */
export async function isSiteMember(locals: { user?: unknown }, site: Site): Promise<boolean> {
	const id = (locals.user as { id?: unknown } | undefined)?.id;
	return typeof id === 'string' && id.length > 0 && (await getSiteRole(site, id)) !== null;
}

/** Rôle de l'utilisateur sur le site, ou `null` s'il n'en a aucun. */
export async function getSiteRole(
	site: Site,
	userId: string
): Promise<SiteRole | null> {
	if (site.user_id === userId) return 'owner';
	const d1 = getServerD1();
	if (!d1) return null;
	const row = await d1
		.prepare('SELECT role FROM site_members WHERE site_id = ? AND user_id = ?')
		.bind(site.id, userId)
		.first<{ role: string }>();
	return isSiteRole(row?.role) ? row.role : null;
}

/**
 * Exige un rôle minimal sur le site. 404 si le site n'existe pas ou si
 * l'utilisateur n'y a aucun rôle (on ne révèle pas son existence), 403 si
 * son rôle est insuffisant.
 */
export async function requireSiteAccess(
	event: AccessEvent,
	siteId: string,
	min: SiteRole = 'author'
): Promise<SiteAccess> {
	const userId = requireUserId(event.locals);
	const site = await getServerDb().getSite(siteId);
	if (!site) throw error(404, 'Site introuvable');

	const role = await getSiteRole(site, userId);
	if (!role) throw error(404, 'Site introuvable');
	// Un site que personne n'a ouvert à cet assistant n'existe pas pour lui, quel que soit le rôle du compte.
	const assistant = event.locals.assistant;
	if (assistant) {
		const d1 = getServerD1();
		if (!d1 || !(await hasSiteGrant(d1, { userId, clientId: assistant.clientId }, site.id))) throw error(404, 'Site introuvable');
	}
	if (!roleAtLeast(role, min)) throw error(403, 'Votre rôle sur ce site ne permet pas cette action.');

	return { userId, site, role };
}

/** Comme `requireSiteAccess`, à partir d'une page. */
export async function requirePageAccess(
	event: AccessEvent,
	pageId: string,
	min: SiteRole = 'author'
): Promise<SiteAccess & { page: Page }> {
	requireUserId(event.locals);
	const page = await getServerDb().getPage(pageId);
	if (!page) throw error(404, 'Page introuvable');
	const access = await requireSiteAccess(event, page.site_id, min);
	return { ...access, page };
}
