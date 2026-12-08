/**
 * LIGHTFRAME — Écrans reliés.
 *
 * Un écran relié est une page d'administration servie par un autre Worker sur le même nom d'hôte
 * (route Cloudflare par chemin). Le site en garde la liste (colonne `sites.linked_screens`,
 * migration 0044) ; chacun apparaît sur la page Extensions et, sauf réglage contraire (`sidebar: false`),
 * dans le menu de l'admin, rubrique « Extensions ».
 * L'autre Worker demande à LightFrame qui est connecté par `GET /api/linked/session`.
 */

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
}

export const LINKED_SCREEN_LABEL_MAX = 60;
export const LINKED_SCREEN_PATH_MAX = 200;
export const LINKED_SCREENS_MAX = 12;
export const LINKED_SCREENS_TRASH_MAX = 24;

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

/** Écran relié valide, libellé débarrassé de ses espaces de bord, réglage de barre latérale normalisé. Lève `LinkedScreenError` sinon. */
export function validateLinkedScreen(value: unknown): LinkedScreen {
	if (typeof value !== 'object' || value === null || Array.isArray(value)) throw new LinkedScreenError('not_an_object');
	const { label: rawLabel, path, sidebar, trashedAt, aiToolsEndpoint } = value as {
		label?: unknown;
		path?: unknown;
		sidebar?: unknown;
		trashedAt?: unknown;
		aiToolsEndpoint?: unknown;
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

	let normalizedTrashedAt: string | undefined;
	if (trashedAt !== undefined) {
		if (
			typeof trashedAt !== 'string' ||
			trashedAt.length === 0 ||
			trashedAt.length > 40 ||
			CONTROL_CHARACTER.test(trashedAt) ||
			Number.isNaN(Date.parse(trashedAt))
		) {
			throw new LinkedScreenError('trashed_at_invalid');
		}
		normalizedTrashedAt = trashedAt;
	}

	// Seul l'état masqué et la mise à la corbeille sont gardés : actif et affiché sont les valeurs par défaut.
	const result: LinkedScreen = { label, path };
	if (sidebar === false) result.sidebar = false;
	if (normalizedTrashedAt) result.trashedAt = normalizedTrashedAt;
	if (normalizedAiEndpoint) result.aiToolsEndpoint = normalizedAiEndpoint;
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
