/**
 * LIGHTFRAME — Écrans reliés.
 *
 * Un écran relié est une page d'administration servie par un autre Worker sur le même nom d'hôte
 * (route Cloudflare par chemin). Le site en garde la liste (colonne `sites.linked_screens`,
 * migration 0044) ; chacun apparaît sur la page Extensions et, sauf réglage contraire (`sidebar: false`),
 * dans le menu de l'admin, rubrique « Extensions ».
 * L'autre Worker demande à LightFrame qui est connecté par `GET /api/linked/session`.
 */

import {
	EXTENSION_PERMISSIONS,
	EXTENSION_SECTION_KINDS,
	type ExtensionPermission,
	type ExtensionSectionKind
} from './contract.js';

const VALID_PERMISSIONS: ReadonlySet<string> = new Set<ExtensionPermission>(EXTENSION_PERMISSIONS);

export interface LinkedScreenSection {
	kind: ExtensionSectionKind;
	label: string;
	path: string;
	aiToolsEndpoint?: string;
}

export interface LinkedScreen {
	label: string;
	/** Chemin absolu sur le même hôte, tel qu'il est écrit dans le lien (`/admin/catalogue`). */
	path: string;
	/** `false` : pas de lien dans la barre latérale. Absent : affiché. */
	sidebar?: false;
	/** Date ISO de mise à la corbeille. Absent : actif. */
	trashedAt?: string;
	/** Optional same-origin AI tools JSON endpoint exposed by the satellite Worker. */
	aiToolsEndpoint?: string;
	/** Optional same-origin public preview URL opened from the top-right action button. */
	publicPreviewPath?: string;
	/** Optional list of same-origin public routes served by this extension (e.g. `['/questionnaire', '/account']`). */
	publicRoutes?: string[];
	/** Optional structured tabs (`content`, `catalog`, `visual`, `engine`) rendered in the extension shell. */
	sections?: LinkedScreenSection[];
	/** SemVer version of this linked/satellite extension (mandatory on newly added entries). */
	version?: string;
	/** ISO UTC timestamp when this extension was installed on the site. */
	installedAt?: string;
	/** ISO date/timestamp of the extension's last published update. */
	updatedAt?: string;
	/** Same-origin mount path serving `/.well-known/lightframe-extension.json`. */
	manifestPath?: string;
	/** Extension identifier declared by the satellite manifest. */
	extensionId?: string;
	/** Minimum LightFrame core version declared by the satellite manifest. */
	minCoreVersion?: string;
	/** Extension author declared by the satellite manifest. */
	author?: string;
	/** Extension description declared by the satellite manifest. */
	description?: string;
	/** Snapshot of permissions approved by an admin when this extension was installed or last approved. */
	approvedPermissions?: ExtensionPermission[];
}

export const LINKED_SCREEN_LABEL_MAX = 60;
export const LINKED_SCREEN_PATH_MAX = 200;
export const LINKED_SCREENS_MAX = 12;
export const LINKED_SCREENS_TRASH_MAX = 24;

const SEMVER_RE = /^\d+\.\d+\.\d+(?:-[a-z0-9.-]+)?$/i;

/** Returns true when `value` is a valid SemVer string (e.g. `1.2.3` or `1.2.3-beta.1`). */
export function isValidSemVer(value: string): boolean {
	return value.length <= 32 && SEMVER_RE.test(value);
}

export type LinkedScreenIssue =
	| 'not_a_list'
	| 'not_an_object'
	| 'label_empty'
	| 'label_too_long'
	| 'label_invalid'
	| 'path_empty'
	| 'path_too_long'
	| 'path_invalid'
	| 'path_duplicate'
	| 'sidebar_invalid'
	| 'trashed_at_invalid'
	| 'version_empty'
	| 'version_invalid'
	| 'installed_at_invalid'
	| 'updated_at_invalid'
	| 'manifest_path_invalid'
	| 'min_core_version_invalid'
	| 'too_many';

const ISSUE_TEXT: Record<LinkedScreenIssue, string> = {
	not_a_list: 'Écrans reliés invalides : tableau attendu.',
	not_an_object: 'Écran relié invalide : objet { label, path } attendu.',
	label_empty: 'Écran relié invalide : libellé vide.',
	label_too_long: `Écran relié invalide : libellé de plus de ${LINKED_SCREEN_LABEL_MAX} caractères.`,
	label_invalid: 'Écran relié invalide : caractère de contrôle dans le libellé.',
	path_empty: 'Écran relié invalide : chemin vide.',
	path_too_long: `Écran relié invalide : chemin de plus de ${LINKED_SCREEN_PATH_MAX} caractères.`,
	path_invalid: 'Écran relié invalide : le chemin doit être un chemin absolu du même hôte (un seul « / » en tête).',
	path_duplicate: 'Écrans reliés invalides : deux écrans ont le même chemin.',
	sidebar_invalid: 'Écran relié invalide : « sidebar » doit être un booléen.',
	trashed_at_invalid: 'Écran relié invalide : « trashedAt » doit être une date ISO valide.',
	version_empty: 'Écran relié invalide : numéro de version requis.',
	version_invalid: 'Écran relié invalide : format SemVer attendu (ex. 1.0.0).',
	installed_at_invalid: 'Écran relié invalide : « installedAt » doit être une date ISO valide.',
	updated_at_invalid: 'Écran relié invalide : « updatedAt » doit être une date ISO valide.',
	manifest_path_invalid: 'Écran relié invalide : chemin de manifeste invalide.',
	min_core_version_invalid: 'Écran relié invalide : « minCoreVersion » invalide (format SemVer attendu).',
	too_many: `Écrans reliés invalides : ${LINKED_SCREENS_MAX} écrans au plus.`
};

export class LinkedScreenError extends Error {
	readonly issue: LinkedScreenIssue;

	constructor(issue: LinkedScreenIssue) {
		super(ISSUE_TEXT[issue]);
		this.name = 'LinkedScreenError';
		this.issue = issue;
	}
}

const CONTROL_CHARACTER = /[\u0000-\u001f\u007f-\u009f]/;
/** Caractères ASCII visibles seulement : ni espace, ni caractère de contrôle, ni caractère à encoder. */
const VISIBLE_ASCII = /^[!-~]+$/;
/** Hôte fictif : sert à vérifier que le navigateur lira le chemin tel qu'il est écrit. */
const PROBE_ORIGIN = 'https://linked-screen.invalid';

function isSameHostPath(path: string): boolean {
	if (!path.startsWith('/') || path.startsWith('//')) return false;
	if (!VISIBLE_ASCII.test(path) || path.includes('\\') || path.includes('//') || path.includes('..')) return false;
	// Un navigateur réécrit certains chemins (`/%2e%2e/`, `/./`) : ceux-là mèneraient ailleurs que ce qui est affiché.
	const resolved = new URL(path, PROBE_ORIGIN);
	return resolved.origin === PROBE_ORIGIN && `${resolved.pathname}${resolved.search}${resolved.hash}` === path;
}

/** Vrai si l'écran relié est dans la corbeille (supprimé de manière réversible). */
export function isLinkedScreenTrashed(screen: LinkedScreen): boolean {
	return typeof screen.trashedAt === 'string' && screen.trashedAt.length > 0;
}

/** Écrans reliés actifs (hors corbeille). */
export function activeLinkedScreens(screens: readonly LinkedScreen[]): LinkedScreen[] {
	return screens.filter((screen) => !isLinkedScreenTrashed(screen));
}

/** Écrans reliés dans la corbeille (récupérables en un clic ou supprimables définitivement). */
export function trashedLinkedScreens(screens: readonly LinkedScreen[]): LinkedScreen[] {
	return screens.filter(isLinkedScreenTrashed);
}

function slugifySegment(raw: string): string {
	return raw
		.normalize('NFD')
		.replace(/[\u0300-\u036f]/g, '')
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, '-')
		.replace(/^-+|-+$/g, '');
}

function baseSlugOfScreen(screen: Pick<LinkedScreen, 'path' | 'label'>): string {
	const pathWithoutQuery = screen.path.split(/[?#]/, 1)[0] ?? '';
	const segments = pathWithoutQuery.split('/').filter(Boolean);
	const lastSegment = segments[segments.length - 1] ?? '';
	const fromPath = slugifySegment(lastSegment);
	if (fromPath) return fromPath;
	const fromLabel = slugifySegment(screen.label);
	return fromLabel || 'extension';
}

/**
 * Associe chaque écran relié actif à un slug d'URL propre et unique
 * (ex. `/admin/catalogue` -> `catalogue`, pour `/admin/extension/catalogue`).
 */
export function linkedScreenSlugs(screens: readonly LinkedScreen[]): Map<string, string> {
	const active = activeLinkedScreens(screens);
	const used = new Set<string>();
	const byPath = new Map<string, string>();
	for (const screen of active) {
		const base = baseSlugOfScreen(screen);
		let candidate = base;
		let index = 2;
		while (used.has(candidate)) {
			candidate = `${base}-${index}`;
			index += 1;
		}
		used.add(candidate);
		byPath.set(screen.path, candidate);
	}
	return byPath;
}

/** Slug d'URL d'un écran relié au sein de la liste du site (ex. `catalogue`). */
export function linkedScreenSlug(screen: LinkedScreen, allScreens: readonly LinkedScreen[]): string {
	return linkedScreenSlugs(allScreens).get(screen.path) ?? baseSlugOfScreen(screen);
}

/** Retrouve l'écran relié actif correspondant au slug d'URL `/admin/extension/<slug>`. */
export function findLinkedScreenBySlug(screens: readonly LinkedScreen[], slug: string): LinkedScreen | null {
	const normalized = slug.trim().toLowerCase();
	if (!normalized) return null;
	const active = activeLinkedScreens(screens);
	const map = linkedScreenSlugs(active);
	for (const screen of active) {
		if (map.get(screen.path) === normalized) return screen;
	}
	return null;
}

const VALID_SECTION_KINDS: ReadonlySet<string> = new Set<ExtensionSectionKind>(EXTENSION_SECTION_KINDS);
const MAX_LINKED_SECTIONS = 8;

/** Écran relié valide, libellé débarrassé de ses espaces de bord, réglage de barre latérale normalisé. Lève `LinkedScreenError` sinon. */
export function validateLinkedScreen(value: unknown): LinkedScreen {
	if (typeof value !== 'object' || value === null || Array.isArray(value)) throw new LinkedScreenError('not_an_object');
	const {
		label: rawLabel,
		path,
		sidebar,
		trashedAt,
		aiToolsEndpoint,
		publicPreviewPath,
		publicRoutes: rawPublicRoutes,
		sections: rawSections,
		version: rawVersion,
		installedAt,
		updatedAt,
		manifestPath,
		extensionId,
		minCoreVersion,
		author,
		description,
		approvedPermissions: rawApprovedPermissions
	} = value as {
		label?: unknown;
		path?: unknown;
		sidebar?: unknown;
		trashedAt?: unknown;
		aiToolsEndpoint?: unknown;
		publicPreviewPath?: unknown;
		publicRoutes?: unknown;
		sections?: unknown;
		version?: unknown;
		installedAt?: unknown;
		updatedAt?: unknown;
		manifestPath?: unknown;
		extensionId?: unknown;
		minCoreVersion?: unknown;
		author?: unknown;
		description?: unknown;
		approvedPermissions?: unknown;
	};

	const label = typeof rawLabel === 'string' ? rawLabel.trim() : '';
	if (!label) throw new LinkedScreenError('label_empty');
	if (label.length > LINKED_SCREEN_LABEL_MAX) throw new LinkedScreenError('label_too_long');
	if (CONTROL_CHARACTER.test(label)) throw new LinkedScreenError('label_invalid');

	if (typeof path !== 'string' || !path) throw new LinkedScreenError('path_empty');
	if (path.length > LINKED_SCREEN_PATH_MAX) throw new LinkedScreenError('path_too_long');
	if (!isSameHostPath(path)) throw new LinkedScreenError('path_invalid');
	if (sidebar !== undefined && typeof sidebar !== 'boolean') throw new LinkedScreenError('sidebar_invalid');

	let normalizedAiEndpoint: string | undefined;
	if (aiToolsEndpoint !== undefined && aiToolsEndpoint !== '') {
		if (
			typeof aiToolsEndpoint !== 'string' ||
			aiToolsEndpoint.length > LINKED_SCREEN_PATH_MAX ||
			!isSameHostPath(aiToolsEndpoint)
		) {
			throw new LinkedScreenError('path_invalid');
		}
		normalizedAiEndpoint = aiToolsEndpoint;
	}

	let normalizedPreviewPath: string | undefined;
	if (publicPreviewPath !== undefined && publicPreviewPath !== '') {
		if (
			typeof publicPreviewPath !== 'string' ||
			publicPreviewPath.length > LINKED_SCREEN_PATH_MAX ||
			!isSameHostPath(publicPreviewPath)
		) {
			throw new LinkedScreenError('path_invalid');
		}
		normalizedPreviewPath = publicPreviewPath;
	}

	let normalizedPublicRoutes: string[] | undefined;
	if (rawPublicRoutes !== undefined) {
		if (!Array.isArray(rawPublicRoutes) || rawPublicRoutes.length > 16) {
			throw new LinkedScreenError('not_a_list');
		}
		const seenRoutes = new Set<string>();
		const outRoutes: string[] = [];
		for (const item of rawPublicRoutes) {
			if (
				typeof item !== 'string' ||
				!item ||
				item.length > LINKED_SCREEN_PATH_MAX ||
				!isSameHostPath(item)
			) {
				throw new LinkedScreenError('path_invalid');
			}
			if (!seenRoutes.has(item)) {
				seenRoutes.add(item);
				outRoutes.push(item);
			}
		}
		if (outRoutes.length > 0) normalizedPublicRoutes = outRoutes;
	}

	let normalizedSections: LinkedScreenSection[] | undefined;
	if (rawSections !== undefined) {
		if (!Array.isArray(rawSections) || rawSections.length > MAX_LINKED_SECTIONS) {
			throw new LinkedScreenError('not_a_list');
		}
		const seenSectionPaths = new Set<string>();
		const out: LinkedScreenSection[] = [];
		for (const item of rawSections) {
			if (typeof item !== 'object' || item === null || Array.isArray(item)) {
				throw new LinkedScreenError('not_an_object');
			}
			const s = item as { kind?: unknown; label?: unknown; path?: unknown; aiToolsEndpoint?: unknown };
			const kind = typeof s.kind === 'string' ? s.kind.trim() : '';
			if (!VALID_SECTION_KINDS.has(kind)) throw new LinkedScreenError('not_an_object');
			const secLabel = typeof s.label === 'string' ? s.label.trim() : '';
			if (!secLabel) throw new LinkedScreenError('label_empty');
			if (secLabel.length > LINKED_SCREEN_LABEL_MAX) throw new LinkedScreenError('label_too_long');
			if (CONTROL_CHARACTER.test(secLabel)) throw new LinkedScreenError('label_invalid');
			if (typeof s.path !== 'string' || !s.path) throw new LinkedScreenError('path_empty');
			if (s.path.length > LINKED_SCREEN_PATH_MAX) throw new LinkedScreenError('path_too_long');
			if (!isSameHostPath(s.path)) throw new LinkedScreenError('path_invalid');
			if (seenSectionPaths.has(s.path)) throw new LinkedScreenError('path_duplicate');
			seenSectionPaths.add(s.path);
			let secAi: string | undefined;
			if (s.aiToolsEndpoint !== undefined && s.aiToolsEndpoint !== '') {
				if (
					typeof s.aiToolsEndpoint !== 'string' ||
					s.aiToolsEndpoint.length > LINKED_SCREEN_PATH_MAX ||
					!isSameHostPath(s.aiToolsEndpoint)
				) {
					throw new LinkedScreenError('path_invalid');
				}
				secAi = s.aiToolsEndpoint;
			}
			out.push({
				kind: kind as ExtensionSectionKind,
				label: secLabel,
				path: s.path,
				...(secAi ? { aiToolsEndpoint: secAi } : {})
			});
		}
		if (out.length > 0) normalizedSections = out;
	}

	const parseOptionalIso = (raw: unknown, issue: LinkedScreenIssue): string | undefined => {
		if (raw === undefined) return undefined;
		if (
			typeof raw !== 'string' ||
			raw.length === 0 ||
			raw.length > 40 ||
			CONTROL_CHARACTER.test(raw) ||
			Number.isNaN(Date.parse(raw))
		) {
			throw new LinkedScreenError(issue);
		}
		return raw;
	};

	const normalizedTrashedAt = parseOptionalIso(trashedAt, 'trashed_at_invalid');
	const normalizedInstalledAt = parseOptionalIso(installedAt, 'installed_at_invalid');
	const normalizedUpdatedAt = parseOptionalIso(updatedAt, 'updated_at_invalid');

	let normalizedVersion: string | undefined;
	if (rawVersion !== undefined) {
		if (typeof rawVersion !== 'string') throw new LinkedScreenError('version_invalid');
		const trimmedVersion = rawVersion.trim();
		if (!trimmedVersion) throw new LinkedScreenError('version_empty');
		if (!isValidSemVer(trimmedVersion)) throw new LinkedScreenError('version_invalid');
		normalizedVersion = trimmedVersion;
	}

	let normalizedManifestPath: string | undefined;
	if (manifestPath !== undefined && manifestPath !== '') {
		if (
			typeof manifestPath !== 'string' ||
			manifestPath.length > LINKED_SCREEN_PATH_MAX ||
			!isSameHostPath(manifestPath)
		) {
			throw new LinkedScreenError('manifest_path_invalid');
		}
		normalizedManifestPath = manifestPath;
	}

	let normalizedMinCoreVersion: string | undefined;
	if (minCoreVersion !== undefined && minCoreVersion !== '') {
		if (typeof minCoreVersion !== 'string' || !isValidSemVer(minCoreVersion.trim())) {
			throw new LinkedScreenError('min_core_version_invalid');
		}
		normalizedMinCoreVersion = minCoreVersion.trim();
	}

	const cleanOptionalText = (raw: unknown, max: number): string | undefined => {
		if (typeof raw !== 'string') return undefined;
		const trimmed = raw.trim();
		if (!trimmed || trimmed.length > max || CONTROL_CHARACTER.test(trimmed)) return undefined;
		return trimmed;
	};

	const normalizedExtensionId = cleanOptionalText(extensionId, 40);
	const normalizedAuthor = cleanOptionalText(author, 80);
	const normalizedDescription = cleanOptionalText(description, 280);

	let normalizedApprovedPermissions: ExtensionPermission[] | undefined;
	if (Array.isArray(rawApprovedPermissions)) {
		const deduped = new Set<ExtensionPermission>();
		for (const item of rawApprovedPermissions) {
			if (typeof item === 'string' && VALID_PERMISSIONS.has(item)) {
				deduped.add(item as ExtensionPermission);
			}
		}
		if (deduped.size > 0) normalizedApprovedPermissions = [...deduped];
	}

	// Seul l'état masqué et la mise à la corbeille sont gardés : actif et affiché sont les valeurs par défaut.
	const result: LinkedScreen = { label, path };
	if (sidebar === false) result.sidebar = false;
	if (normalizedTrashedAt) result.trashedAt = normalizedTrashedAt;
	if (normalizedAiEndpoint) result.aiToolsEndpoint = normalizedAiEndpoint;
	if (normalizedPreviewPath) result.publicPreviewPath = normalizedPreviewPath;
	if (normalizedPublicRoutes) result.publicRoutes = normalizedPublicRoutes;
	if (normalizedSections) result.sections = normalizedSections;
	if (normalizedVersion) result.version = normalizedVersion;
	if (normalizedInstalledAt) result.installedAt = normalizedInstalledAt;
	if (normalizedUpdatedAt) result.updatedAt = normalizedUpdatedAt;
	if (normalizedManifestPath) result.manifestPath = normalizedManifestPath;
	if (normalizedExtensionId) result.extensionId = normalizedExtensionId;
	if (normalizedMinCoreVersion) result.minCoreVersion = normalizedMinCoreVersion;
	if (normalizedAuthor) result.author = normalizedAuthor;
	if (normalizedDescription) result.description = normalizedDescription;
	if (normalizedApprovedPermissions) result.approvedPermissions = normalizedApprovedPermissions;
	return result;
}

/** Liste d'écrans reliés valide, prête à être enregistrée. Lève `LinkedScreenError` à la première anomalie. */
export function validateLinkedScreens(value: unknown): LinkedScreen[] {
	if (!Array.isArray(value)) throw new LinkedScreenError('not_a_list');
	if (value.length > LINKED_SCREENS_MAX + LINKED_SCREENS_TRASH_MAX) throw new LinkedScreenError('too_many');
	const screens = value.map(validateLinkedScreen);
	if (activeLinkedScreens(screens).length > LINKED_SCREENS_MAX) throw new LinkedScreenError('too_many');
	if (new Set(screens.map((screen) => screen.path)).size !== screens.length) throw new LinkedScreenError('path_duplicate');
	return screens;
}

/**
 * Écrans reliés à partir de la valeur stockée ou reçue du serveur : seuls les écrans valides sont
 * rendus, pour qu'une entrée abîmée ne devienne jamais un lien du menu. L'écriture, elle, passe
 * par `validateLinkedScreens`, qui refuse toute la liste.
 */
export function parseLinkedScreens(value: unknown): LinkedScreen[] {
	if (!Array.isArray(value)) throw new LinkedScreenError('not_a_list');
	const screens: LinkedScreen[] = [];
	for (const entry of value.slice(0, LINKED_SCREENS_MAX + LINKED_SCREENS_TRASH_MAX)) {
		try {
			const screen = validateLinkedScreen(entry);
			if (!screens.some((kept) => kept.path === screen.path)) screens.push(screen);
		} catch (error) {
			if (!(error instanceof LinkedScreenError)) throw error;
		}
	}
	return screens;
}
