/**
 * LIGHTFRAME — Mobile companion bootstrap payload builder.
 *
 * Returns instance capabilities, authenticated account summary, current device info,
 * and every accessible site with its role, active extensions, linked screens, collections
 * and AI chat readiness so the Flutter app renders only modules available on each site.
 */

import type { D1Like } from '#lib/db/d1-adapter.js';
import type { DatabaseAdapter } from '#lib/db/types.js';
import { activeExtensions, type ExtensionId } from '#lib/extensions/index.js';
import { activeLinkedScreens } from '#lib/extensions/linked-screens.js';
import { resolveSiteAiRuntime } from '#lib/server/ai-chat/settings.js';
import { getEnvString, getWorkersAiBinding, type EnvBindings } from '#lib/server/platform.js';
import { roleAtLeast, type SiteRole } from '#lib/utils/site-roles.js';
import {
	MOBILE_API_VERSION,
	type MobileAuthenticatedUser,
	type MobileDeviceSummary
} from './sessions.js';

export interface MobileSiteBootstrap {
	id: string;
	name: string;
	slug: string;
	customDomain: string | null;
	faviconUrl: string | null;
	isPublished: boolean;
	staging: boolean;
	role: SiteRole;
	extensions: Array<{
		id: ExtensionId;
		name: string;
	}>;
	linkedScreens: Array<{
		label: string;
		path: string;
	}>;
	collections: Array<{
		id: string;
		name: string;
		slug: string;
	}>;
	capabilities: {
		canEdit: boolean;
		canPublish: boolean;
		canManageSettings: boolean;
		canUseAi: boolean;
		aiConfigured: boolean;
	};
}

export interface MobileBootstrapPayload {
	apiVersion: number;
	instance: {
		version: string;
		mode: 'site' | 'product';
		origin: string;
	};
	user: {
		id: string;
		email: string;
		name: string | null;
		username: string | null;
		locale: string | null;
		twoFactorEnabled: boolean;
	};
	device: MobileDeviceSummary | null;
	sites: MobileSiteBootstrap[];
}

async function resolveRoleMap(
	d1: D1Like | null,
	userId: string
): Promise<Map<string, SiteRole>> {
	const roles = new Map<string, SiteRole>();
	if (!d1) return roles;
	try {
		const { results } = await d1
			.prepare('SELECT site_id, role FROM site_members WHERE user_id = ?')
			.bind(userId)
			.all<{ site_id: string; role: string }>();
		for (const row of results ?? []) {
			if (
				row.role === 'owner' ||
				row.role === 'admin' ||
				row.role === 'editor' ||
				row.role === 'author'
			) {
				roles.set(row.site_id, row.role);
			}
		}
	} catch {
		// Older databases without site_members fall back to site ownership.
	}
	return roles;
}

export async function buildMobileBootstrap(input: {
	cmsDb: DatabaseAdapter;
	cmsD1: D1Like | null;
	user: MobileAuthenticatedUser;
	device: MobileDeviceSummary | null;
	origin: string;
	instanceVersion: string;
	monoSite: boolean;
	envBindings?: EnvBindings;
}): Promise<MobileBootstrapPayload> {
	const { cmsDb, cmsD1, user, device, origin, instanceVersion, monoSite, envBindings } = input;
	const [sites, memberRoles] = await Promise.all([
		cmsDb.getSites(user.id),
		resolveRoleMap(cmsD1, user.id)
	]);

	const instanceSecret = getEnvString('BETTER_AUTH_SECRET', envBindings) || undefined;
	const envOpenAiKey = getEnvString('OPENAI_API_KEY', envBindings) || undefined;
	const workersAiModel = getEnvString('AI_MODEL', envBindings) || undefined;
	const hasWorkersAi = Boolean(getWorkersAiBinding(envBindings));

	const sitePayloads = await Promise.all(
		sites.map(async (site): Promise<MobileSiteBootstrap | null> => {
			const role: SiteRole | null = site.user_id === user.id ? 'owner' : (memberRoles.get(site.id) ?? null);
			if (!role) return null;

			const [collections, aiRuntime] = await Promise.all([
				cmsDb
					.getCollections(site.id)
					.then((list) => list.map((col) => ({ id: col.id, name: col.name, slug: col.slug })))
					.catch(() => []),
				cmsD1
					? resolveSiteAiRuntime(cmsD1, site.id, {
							instanceSecret,
							envOpenAiKey,
							hasWorkersAi,
							workersAiModel
						}).catch(() => null)
					: Promise.resolve(null)
			]);

			const extensions = activeExtensions(site.extensions).map((ext) => ({
				id: ext.id,
				name: ext.name
			}));
			const linkedScreens = activeLinkedScreens(site.linked_screens).map((screen) => ({
				label: screen.label,
				path: screen.path
			}));

			return {
				id: site.id,
				name: site.name,
				slug: site.slug,
				customDomain: site.custom_domain ?? null,
				faviconUrl: site.favicon_url ?? null,
				isPublished: site.is_published,
				staging: site.seo_defaults?.noindex === true,
				role,
				extensions,
				linkedScreens,
				collections,
				capabilities: {
					canEdit: roleAtLeast(role, 'author'),
					canPublish: roleAtLeast(role, 'editor'),
					canManageSettings: roleAtLeast(role, 'admin'),
					canUseAi: roleAtLeast(role, 'author') && Boolean(aiRuntime),
					aiConfigured: Boolean(aiRuntime)
				}
			};
		})
	);

	return {
		apiVersion: MOBILE_API_VERSION,
		instance: {
			version: instanceVersion,
			mode: monoSite ? 'site' : 'product',
			origin: origin.replace(/\/+$/, '')
		},
		user: {
			id: user.id,
			email: user.email,
			name: user.name,
			username: user.displayUsername?.trim() || user.username?.trim() || null,
			locale: user.locale,
			twoFactorEnabled: user.twoFactorEnabled
		},
		device,
		sites: sitePayloads.filter((entry): entry is MobileSiteBootstrap => entry !== null)
	};
}
