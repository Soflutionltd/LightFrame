/**
 * LIGHTFRAME — Registre d'administration des extensions (icône, accueil, menu, commandes ⌘K, raccourcis).
 * Chaque extension définit ses apports dans `src/lib/extensions/<id>/admin.ts`.
 */
import type { ExtensionId } from './index.js';
import type {
	ExtensionAdmin,
	ExtensionAdminManifest,
	ExtensionCommand,
	ExtensionIcon,
	ExtensionNavChild,
	ExtensionNavSection,
	ExtensionShortcut
} from './manifest.js';
import { galleryAdminManifest } from './gallery/admin.js';
import { shopAdminManifest } from './shop/admin.js';
import { appstatsAdminManifest } from './appstats/admin.js';

export type {
	ExtensionAdmin,
	ExtensionAdminManifest,
	ExtensionCommand,
	ExtensionIcon,
	ExtensionNavChild,
	ExtensionNavSection,
	ExtensionShortcut
};

const ADMIN_MANIFEST_BY_ID: Record<ExtensionId, ExtensionAdminManifest> = {
	gallery: galleryAdminManifest,
	shop: shopAdminManifest,
	appstats: appstatsAdminManifest
};

/** Icône d'une extension dans la bibliothèque et les réglages. */
export function extensionIcon(id: ExtensionId): ExtensionIcon {
	return ADMIN_MANIFEST_BY_ID[id].icon;
}

/** Page d'accueil d'une extension, relative à la base du site. */
export function extensionHome(id: ExtensionId): string {
	return ADMIN_MANIFEST_BY_ID[id].home;
}

/** Apports des extensions actives, dans l'ordre du registre. */
export function extensionAdmin(active: readonly ExtensionId[]): Omit<ExtensionAdmin, 'home'> {
	const parts = active.map((id) => ADMIN_MANIFEST_BY_ID[id]);
	return {
		nav: parts.flatMap((part) => part.nav),
		commands: parts.flatMap((part) => part.commands),
		shortcuts: parts.flatMap((part) => part.shortcuts)
	};
}
