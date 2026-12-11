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

export const EXTENSION_PERMISSIONS = [
	'pages:read',
	'pages:write',
	'posts:read',
	'posts:write',
	'collections:read',
	'collections:write',
	'media:read',
	'media:write',
	'site:read',
	'shop:read',
	'shop:write',
	'payments:manage',
	'subscriptions:read',
	'subscriptions:write',
	'events:subscribe',
	'events:emit'
] as const;

export type ExtensionPermission = (typeof EXTENSION_PERMISSIONS)[number];

const VALID_PERMISSIONS: ReadonlySet<string> = new Set<ExtensionPermission>(EXTENSION_PERMISSIONS);

const EXTENSION_ID_RE = /^[a-z0-9](?:[a-z0-9-]{0,38}[a-z0-9])?$/;
const SEMVER_RE = /^\d+\.\d+\.\d+(?:-[a-z0-9.-]+)?$/i;
const SAME_HOST_PATH_RE = /^\/[!-~]*$/;

export const EXTENSION_SECTION_KINDS = ['content', 'catalog', 'visual', 'engine'] as const;
export type ExtensionSectionKind = (typeof EXTENSION_SECTION_KINDS)[number];

const VALID_SECTION_KINDS: ReadonlySet<string> = new Set<ExtensionSectionKind>(EXTENSION_SECTION_KINDS);
const MAX_EXTENSION_SECTIONS = 8;
const MAX_PUBLIC_ROUTES = 16;

function validatePublicRoutes(raw: unknown, field: string): string[] | undefined {
	if (raw === undefined) return undefined;
	if (!Array.isArray(raw) || raw.length > MAX_PUBLIC_ROUTES) {
		throw new ExtensionManifestError(`${field} doit être un tableau de ${MAX_PUBLIC_ROUTES} routes au plus.`);
	}
	const out: string[] = [];
	const seen = new Set<string>();
	for (let idx = 0; idx < raw.length; idx += 1) {
		const route = validateSameHostPath(nonEmptyString(raw[idx], `${field}[${idx}]`, 200), `${field}[${idx}]`);
		if (!seen.has(route)) {
			seen.add(route);
			out.push(route);
		}
	}
	return out.length > 0 ? out : undefined;
}

export interface ExtensionSectionContribution {
	kind: ExtensionSectionKind;
	label: string;
	path: string;
	/** Optional same-origin AI tools JSON endpoint scoped to this section. */
	aiToolsEndpoint?: string;
}

export interface ExtensionScreenContribution {
	label: string;
	path: string;
	sidebar?: boolean;
	/** Optional same-origin AI tools JSON endpoint for this screen (e.g. `/admin/catalogue/api/ai-tools`). */
	aiToolsEndpoint?: string;
	/** Optional same-origin public URL opened from the top-right preview button (e.g. `/questionnaire`). */
	publicPreviewPath?: string;
	/** Optional list of same-origin public routes served by this extension (e.g. `['/questionnaire', '/account']`). */
	publicRoutes?: string[];
	/** Optional structured tabs inside the extension shell (`content`, `catalog`, `visual`, `engine`). */
	sections?: ExtensionSectionContribution[];
}

export interface ExtensionManifestSignature {
	algorithm: 'Ed25519';
	keyId: string;
	/** ISO UTC publication timestamp covered by the Ed25519 signature. */
	signedAt: string;
	/** Base64-encoded Ed25519 signature over the canonical manifest payload. */
	value: string;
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
	/** Optional default same-origin public preview URL for this extension. */
	publicPreviewPath?: string;
	/** Optional list of same-origin public routes served by this extension (used by AI discovery). */
	publicRoutes?: string[];
	/** Optional default structured sections (`content`, `catalog`, `visual`, `engine`). */
	sections?: ExtensionSectionContribution[];
	/** Optional ISO date (YYYY-MM-DD or ISO-8601) of the extension's last update. */
	updatedAt?: string;
	/** Marks the extension as deprecated or unmaintained. */
	deprecated?: boolean;
	/** Optional list of known security advisories affecting this extension version. */
	securityAdvisories?: string[];
	/** Optional cryptographic Ed25519 attestation binding version, permissions, routes, and release date. */
	signature?: ExtensionManifestSignature;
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

function validateSections(raw: unknown, field: string): ExtensionSectionContribution[] | undefined {
	if (raw === undefined) return undefined;
	if (!Array.isArray(raw) || raw.length > MAX_EXTENSION_SECTIONS) {
		throw new ExtensionManifestError(`${field} doit être un tableau de ${MAX_EXTENSION_SECTIONS} sections au plus.`);
	}
	const out: ExtensionSectionContribution[] = [];
	const seenPaths = new Set<string>();
	for (let idx = 0; idx < raw.length; idx += 1) {
		const item = raw[idx];
		if (!isRecord(item)) throw new ExtensionManifestError(`${field}[${idx}] invalide.`);
		const kind = typeof item.kind === 'string' ? item.kind.trim() : '';
		if (!VALID_SECTION_KINDS.has(kind)) {
			throw new ExtensionManifestError(`${field}[${idx}].kind invalide (attendu : content, catalog, visual ou engine).`);
		}
		const label = nonEmptyString(item.label, `${field}[${idx}].label`, 40);
		const path = validateSameHostPath(nonEmptyString(item.path, `${field}[${idx}].path`, 200), `${field}[${idx}].path`);
		if (seenPaths.has(path)) {
			throw new ExtensionManifestError(`${field}[${idx}].path en double : ${path}.`);
		}
		seenPaths.add(path);
		let sectionAiEndpoint: string | undefined;
		if (item.aiToolsEndpoint !== undefined) {
			sectionAiEndpoint = validateSameHostPath(
				nonEmptyString(item.aiToolsEndpoint, `${field}[${idx}].aiToolsEndpoint`, 200),
				`${field}[${idx}].aiToolsEndpoint`
			);
		}
		out.push({
			kind: kind as ExtensionSectionKind,
			label,
			path,
			...(sectionAiEndpoint ? { aiToolsEndpoint: sectionAiEndpoint } : {})
		});
	}
	return out.length > 0 ? out : undefined;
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

	let publicPreviewPath: string | undefined;
	if (raw.publicPreviewPath !== undefined) {
		publicPreviewPath = validateSameHostPath(
			nonEmptyString(raw.publicPreviewPath, 'publicPreviewPath', 200),
			'publicPreviewPath'
		);
	}

	const publicRoutes = validatePublicRoutes(raw.publicRoutes, 'publicRoutes');
	const sections = validateSections(raw.sections, 'sections');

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
			let screenPreviewPath: string | undefined;
			if (item.publicPreviewPath !== undefined) {
				screenPreviewPath = validateSameHostPath(
					nonEmptyString(item.publicPreviewPath, `screens[${idx}].publicPreviewPath`, 200),
					`screens[${idx}].publicPreviewPath`
				);
			}
			const screenPublicRoutes = validatePublicRoutes(item.publicRoutes, `screens[${idx}].publicRoutes`);
			const screenSections = validateSections(item.sections, `screens[${idx}].sections`);
			return {
				label,
				path,
				...(item.sidebar !== undefined ? { sidebar: item.sidebar } : {}),
				...(screenAiEndpoint ? { aiToolsEndpoint: screenAiEndpoint } : {}),
				...(screenPreviewPath ? { publicPreviewPath: screenPreviewPath } : {}),
				...(screenPublicRoutes ? { publicRoutes: screenPublicRoutes } : {}),
				...(screenSections ? { sections: screenSections } : {})
			};
		});
	}

	if (mode === 'satellite' && (!screens || screens.length === 0) && !entry) {
		throw new ExtensionManifestError('Une extension satellite doit déclarer au moins un écran (screens) ou un chemin entry.');
	}

	let updatedAt: string | undefined;
	if (raw.updatedAt !== undefined) {
		updatedAt = nonEmptyString(raw.updatedAt, 'updatedAt', 40);
		if (Number.isNaN(Date.parse(updatedAt))) {
			throw new ExtensionManifestError('updatedAt invalide (date ISO attendue).');
		}
	}

	let deprecated: boolean | undefined;
	if (raw.deprecated !== undefined) {
		if (typeof raw.deprecated !== 'boolean') {
			throw new ExtensionManifestError('deprecated doit être un booléen.');
		}
		if (raw.deprecated) deprecated = true;
	}

	let securityAdvisories: string[] | undefined;
	if (raw.securityAdvisories !== undefined) {
		if (!Array.isArray(raw.securityAdvisories) || raw.securityAdvisories.length > 10) {
			throw new ExtensionManifestError('securityAdvisories doit être un tableau de 10 entrées au plus.');
		}
		const cleaned = raw.securityAdvisories.map((entryItem, idx) =>
			nonEmptyString(entryItem, `securityAdvisories[${idx}]`, 200)
		);
		if (cleaned.length > 0) securityAdvisories = cleaned;
	}

	let signature: ExtensionManifestSignature | undefined;
	if (raw.signature !== undefined) {
		if (!isRecord(raw.signature)) {
			throw new ExtensionManifestError('signature doit être un objet.');
		}
		if (raw.signature.algorithm !== 'Ed25519') {
			throw new ExtensionManifestError('signature.algorithm doit valoir "Ed25519".');
		}
		const keyId = nonEmptyString(raw.signature.keyId, 'signature.keyId', 64);
		const signedAt = nonEmptyString(raw.signature.signedAt, 'signature.signedAt', 40);
		if (Number.isNaN(Date.parse(signedAt))) {
			throw new ExtensionManifestError('signature.signedAt invalide (date ISO attendue).');
		}
		const value = nonEmptyString(raw.signature.value, 'signature.value', 200);
		signature = { algorithm: 'Ed25519', keyId, signedAt, value };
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
		...(aiToolsEndpoint ? { aiToolsEndpoint } : {}),
		...(publicPreviewPath ? { publicPreviewPath } : {}),
		...(publicRoutes ? { publicRoutes } : {}),
		...(sections ? { sections } : {}),
		...(updatedAt ? { updatedAt } : {}),
		...(deprecated ? { deprecated } : {}),
		...(securityAdvisories ? { securityAdvisories } : {}),
		...(signature ? { signature } : {})
	};
}
