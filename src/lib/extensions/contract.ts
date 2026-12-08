/**
 * LIGHTFRAME — Contrat versionné (apiVersion: 1) des extensions externes (façon Home Assistant / HACS).
 *
 * Deux modes de déploiement partagent le même manifeste `lightframe.extension.json` :
 *  - `satellite` : Worker externe monté sur le même domaine (ex. `/admin/crm`), authentifié par
 *    `GET /api/linked/session` et pilotant le site via `/api/v1/...`. Zéro rebuild de LightFrame.
 *  - `compiled`  : dossier/paquet externe assemblé au build par `scripts/extensions/sync.mjs`
 *    (tables SQL préfixées `ext_<id>_`, widgets SSR, hooks serveur, écrans admin), sans jamais
 *    modifier le moteur LightFrame.
 */

export const EXTENSION_API_VERSION = 1 as const;

export type ExtensionRuntimeMode = 'compiled' | 'satellite';

export type ExtensionPermission =
	| 'pages:read'
	| 'pages:write'
	| 'posts:read'
	| 'posts:write'
	| 'collections:read'
	| 'collections:write'
	| 'media:read'
	| 'media:write'
	| 'site:read';

const VALID_PERMISSIONS: ReadonlySet<string> = new Set<ExtensionPermission>([
	'pages:read',
	'pages:write',
	'posts:read',
	'posts:write',
	'collections:read',
	'collections:write',
	'media:read',
	'media:write',
	'site:read'
]);

const EXTENSION_ID_RE = /^[a-z0-9](?:[a-z0-9-]{0,38}[a-z0-9])?$/;
const SEMVER_RE = /^\d+\.\d+\.\d+(?:-[a-z0-9.-]+)?$/i;
const SAME_HOST_PATH_RE = /^\/[!-~]*$/;

export interface ExtensionScreenContribution {
	label: string;
	path: string;
	sidebar?: boolean;
	/** Optional same-origin AI tools JSON endpoint for this screen (e.g. `/admin/catalogue/api/ai-tools`). */
	aiToolsEndpoint?: string;
}

export interface LightFrameExtensionPackageManifest {
	apiVersion: typeof EXTENSION_API_VERSION;
	id: string;
	name: string;
	version: string;
	description: string;
	author: string;
	mode: ExtensionRuntimeMode;
	minCoreVersion?: string;
	/** Préfixe SQL imposé pour les extensions compilées (`ext_<id_snake>_`). */
	tablePrefix?: string;
	permissions: ExtensionPermission[];
	/** Chemin d'entrée (relatif pour compiled, chemin absolu même hôte pour satellite). */
	entry?: string;
	/** Écrans exposés dans la barre latérale et ⌘K (mode satellite). */
	screens?: ExtensionScreenContribution[];
	/** Optional default same-origin AI tools endpoint for satellite screens. */
	aiToolsEndpoint?: string;
}

export class ExtensionManifestError extends Error {
	constructor(message: string) {
		super(message);
		this.name = 'ExtensionManifestError';
	}
}

/** Préfixe SQL attendu pour une extension externe compilée : `ext_<id_en_snake>_`. */
export function expectedTablePrefix(extensionId: string): string {
	return `ext_${extensionId.replace(/-/g, '_')}_`;
}

/** Vérifie qu'un nom de table SQL appartient bien à l'espace de noms isolé de l'extension. */
export function isExtensionTableAllowed(extensionId: string, tableName: string): boolean {
	const prefix = expectedTablePrefix(extensionId);
	return tableName.startsWith(prefix) && /^[a-z][a-z0-9_]{2,60}$/.test(tableName);
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function nonEmptyString(value: unknown, field: string, max: number): string {
	if (typeof value !== 'string' || !value.trim()) {
		throw new ExtensionManifestError(`Champ « ${field} » manquant ou vide.`);
	}
	const trimmed = value.trim();
	if (trimmed.length > max) {
		throw new ExtensionManifestError(`Champ « ${field} » trop long (${max} caractères maximum).`);
	}
	return trimmed;
}

function validateSameHostPath(path: string, field: string): string {
	if (
		!SAME_HOST_PATH_RE.test(path) ||
		path.startsWith('//') ||
		path.includes('..') ||
		path.includes('\\')
	) {
		throw new ExtensionManifestError(`Champ « ${field} » invalide : chemin absolu sur le même hôte attendu.`);
	}
	return path;
}

/** Valide un manifeste `lightframe.extension.json` (ou `/.well-known/lightframe-extension.json`). */
export function validateExtensionPackageManifest(raw: unknown): LightFrameExtensionPackageManifest {
	if (!isRecord(raw)) throw new ExtensionManifestError('Manifeste d’extension invalide : objet JSON attendu.');
	if (raw.apiVersion !== EXTENSION_API_VERSION) {
		throw new ExtensionManifestError(`apiVersion non prise en charge (attendu : ${EXTENSION_API_VERSION}).`);
	}

	const id = nonEmptyString(raw.id, 'id', 40);
	if (!EXTENSION_ID_RE.test(id)) {
		throw new ExtensionManifestError('Identifiant d’extension invalide (minuscules, chiffres et tirets uniquement).');
	}

	const name = nonEmptyString(raw.name, 'name', 80);
	const version = nonEmptyString(raw.version, 'version', 32);
	if (!SEMVER_RE.test(version)) {
		throw new ExtensionManifestError('Version d’extension invalide (format SemVer x.y.z attendu).');
	}

	const description = nonEmptyString(raw.description, 'description', 280);
	const author = nonEmptyString(raw.author, 'author', 80);

	if (raw.mode !== 'compiled' && raw.mode !== 'satellite') {
		throw new ExtensionManifestError('Mode invalide : « compiled » ou « satellite » attendu.');
	}
	const mode: ExtensionRuntimeMode = raw.mode;

	let minCoreVersion: string | undefined;
	if (raw.minCoreVersion !== undefined) {
		minCoreVersion = nonEmptyString(raw.minCoreVersion, 'minCoreVersion', 32);
		if (!SEMVER_RE.test(minCoreVersion)) {
			throw new ExtensionManifestError('minCoreVersion invalide (format SemVer x.y.z attendu).');
		}
	}

	const rawPermissions = raw.permissions ?? [];
	if (!Array.isArray(rawPermissions)) {
		throw new ExtensionManifestError('permissions doit être un tableau.');
	}
	const permissions: ExtensionPermission[] = [];
	for (const perm of rawPermissions) {
		if (typeof perm !== 'string' || !VALID_PERMISSIONS.has(perm)) {
			throw new ExtensionManifestError(`Permission inconnue : ${String(perm)}.`);
		}
		if (!permissions.includes(perm as ExtensionPermission)) {
			permissions.push(perm as ExtensionPermission);
		}
	}

	let tablePrefix: string | undefined;
	if (raw.tablePrefix !== undefined) {
		tablePrefix = nonEmptyString(raw.tablePrefix, 'tablePrefix', 50);
		if (tablePrefix !== expectedTablePrefix(id)) {
			throw new ExtensionManifestError(`tablePrefix doit valoir « ${expectedTablePrefix(id)} » pour l’extension « ${id} ».`);
		}
	}

	let entry: string | undefined;
	if (raw.entry !== undefined) {
		entry = nonEmptyString(raw.entry, 'entry', 200);
		if (mode === 'satellite') {
			validateSameHostPath(entry, 'entry');
		}
	}

	let aiToolsEndpoint: string | undefined;
	if (raw.aiToolsEndpoint !== undefined) {
		aiToolsEndpoint = validateSameHostPath(
			nonEmptyString(raw.aiToolsEndpoint, 'aiToolsEndpoint', 200),
			'aiToolsEndpoint'
		);
	}

	let screens: ExtensionScreenContribution[] | undefined;
	if (raw.screens !== undefined) {
		if (!Array.isArray(raw.screens) || raw.screens.length > 12) {
			throw new ExtensionManifestError('screens doit être un tableau de 12 écrans au plus.');
		}
		screens = raw.screens.map((item, idx) => {
			if (!isRecord(item)) throw new ExtensionManifestError(`screens[${idx}] invalide.`);
			const label = nonEmptyString(item.label, `screens[${idx}].label`, 60);
			const path = validateSameHostPath(nonEmptyString(item.path, `screens[${idx}].path`, 200), `screens[${idx}].path`);
			if (item.sidebar !== undefined && typeof item.sidebar !== 'boolean') {
				throw new ExtensionManifestError(`screens[${idx}].sidebar doit être un booléen.`);
			}
			let screenAiEndpoint: string | undefined;
			if (item.aiToolsEndpoint !== undefined) {
				screenAiEndpoint = validateSameHostPath(
					nonEmptyString(item.aiToolsEndpoint, `screens[${idx}].aiToolsEndpoint`, 200),
					`screens[${idx}].aiToolsEndpoint`
				);
			}
			return {
				label,
				path,
				...(item.sidebar !== undefined ? { sidebar: item.sidebar } : {}),
				...(screenAiEndpoint ? { aiToolsEndpoint: screenAiEndpoint } : {})
			};
		});
	}

	if (mode === 'satellite' && (!screens || screens.length === 0) && !entry) {
		throw new ExtensionManifestError('Une extension satellite doit déclarer au moins un écran (screens) ou un chemin entry.');
	}

	return {
		apiVersion: EXTENSION_API_VERSION,
		id,
		name,
		version,
		description,
		author,
		mode,
		...(minCoreVersion ? { minCoreVersion } : {}),
		...(tablePrefix ? { tablePrefix } : {}),
		permissions,
		...(entry ? { entry } : {}),
		...(screens ? { screens } : {}),
		...(aiToolsEndpoint ? { aiToolsEndpoint } : {})
	};
}
