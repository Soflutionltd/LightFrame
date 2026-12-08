/**
 * LIGHTFRAME — Registre des extensions intégrées.
 *
 * Le menu, le tableau de bord et le constructeur sont les mêmes pour tous les sites.
 * Ce qui relève d'un métier (galerie d'art, boutique, statistiques d'app…) vit dans une extension
 * isolée sous `src/lib/extensions/<id>/` et s'active site par site (`sites.extensions`).
 *
 * Pour ajouter une nouvelle extension : créer `src/lib/extensions/<id>/` (`manifest.ts`, `admin.ts`,
 * `server.ts`, `admin/layout-guard.ts`, `index.ts`) puis l'enregistrer ici, dans `admin.ts` et `server.ts`.
 */
import type { ExtensionMeta } from './manifest.js';
import { galleryManifest } from './gallery/manifest.js';
import { shopManifest } from './shop/manifest.js';
import { appstatsManifest } from './appstats/manifest.js';

export const EXTENSION_IDS = ['gallery', 'shop', 'appstats'] as const;
export type ExtensionId = (typeof EXTENSION_IDS)[number];

export type ExtensionDefinition = ExtensionMeta<ExtensionId>;

export const EXTENSIONS: readonly ExtensionDefinition[] = [
	galleryManifest,
	shopManifest,
	appstatsManifest
];

export function isExtensionId(value: unknown): value is ExtensionId {
	return typeof value === 'string' && (EXTENSION_IDS as readonly string[]).includes(value);
}

export function getExtensionManifest(id: ExtensionId): ExtensionDefinition {
	const found = EXTENSIONS.find((entry) => entry.id === id);
	if (!found) throw new Error(`Unknown extension: ${id}`);
	return found;
}

/** Returns the active built-in extension owning `relPath` (relative to the site admin base path), or `null`. */
export function extensionForAdminPath(active: readonly ExtensionId[], relPath: string): ExtensionId | null {
	if (!relPath || relPath === '/') return null;
	for (const id of active) {
		const prefixes = getExtensionManifest(id).adminPaths ?? [];
		for (const prefix of prefixes) {
			if (relPath === prefix || relPath.startsWith(`${prefix}/`)) return id;
		}
	}
	return null;
}

/**
 * Liste d'extensions actives à partir de la valeur stockée.
 * Les identifiants inconnus (extension retirée du code) sont ignorés ; l'ordre suit `EXTENSION_IDS`.
 */
export function parseExtensions(value: unknown): ExtensionId[] {
	if (!Array.isArray(value)) throw new Error('Liste d’extensions invalide : tableau attendu.');
	return EXTENSION_IDS.filter((id) => value.includes(id));
}

export function hasExtension(active: readonly ExtensionId[], id: ExtensionId): boolean {
	return active.includes(id);
}

/** Extensions actives, dans l'ordre du registre. */
export function activeExtensions(active: readonly ExtensionId[]): ExtensionDefinition[] {
	return EXTENSIONS.filter((ext) => active.includes(ext.id));
}

const OWNER_OF_COMPONENT = new Map(
	EXTENSIONS.flatMap((ext) => ext.components.map((name) => [name, ext.id] as const))
);
const OWNER_OF_TEMPLATE = new Map(
	EXTENSIONS.flatMap((ext) => ext.templates.map((id) => [id, ext.id] as const))
);

/** Un composant du cœur est toujours disponible ; celui d'une extension, si elle est active. */
export function isComponentAvailable(component: string, active: readonly ExtensionId[]): boolean {
	const owner = OWNER_OF_COMPONENT.get(component);
	return owner === undefined || active.includes(owner);
}

export function isTemplateAvailable(templateId: string, active: readonly ExtensionId[]): boolean {
	const owner = OWNER_OF_TEMPLATE.get(templateId);
	return owner === undefined || active.includes(owner);
}
