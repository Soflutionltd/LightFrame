/**
 * LIGHTFRAME — Extensions intégrées.
 *
 * Le menu, le tableau de bord et le constructeur sont les mêmes pour tous les sites.
 * Ce qui relève d'un métier (galerie d'art…) vit dans une extension, activée site par site
 * (colonne `sites.extensions`, migration 0013). Désactiver une extension masque ses écrans,
 * ses widgets et ses pages publiques ; ses données restent en base.
 */

import { m } from '#lib/paraglide/messages.js';

export const EXTENSION_IDS = ['gallery', 'shop'] as const;
export type ExtensionId = (typeof EXTENSION_IDS)[number];

export interface ExtensionDefinition {
	id: ExtensionId;
	name: string;
	description: string;
	/** Composants du constructeur propres à l'extension. */
	components: readonly string[];
	/** Modèles de page propres à l'extension. */
	templates: readonly string[];
}

export const EXTENSIONS: readonly ExtensionDefinition[] = [
	{
		id: 'gallery',
		get name() {
			return m.ext_gallery_name();
		},
		get description() {
			return m.ext_gallery_description();
		},
		components: ['ArtworkGrid', 'ArtistIndex', 'ExhibitionTimeline', 'CatalogueArtist', 'CatalogueArtwork'],
		templates: ['gallery']
	},
	{
		id: 'shop',
		get name() {
			return m.ext_shop_name();
		},
		get description() {
			return m.ext_shop_description();
		},
		components: [],
		templates: []
	}
];

export function isExtensionId(value: unknown): value is ExtensionId {
	return typeof value === 'string' && (EXTENSION_IDS as readonly string[]).includes(value);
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
