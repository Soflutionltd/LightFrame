/**
 * LIGHTFRAME — Bibliothèque des extensions : service central en flotte, sinon extensions intégrées
 * (instances auto-hébergées sans liaison UPDATER).
 */

import { getLocale } from '#lib/i18n.js';
import { EXTENSIONS } from '#lib/extensions/index.js';
import {
	builtInCatalog,
	mergeCatalogWithBuiltIns,
	parseCatalog,
	type CatalogExtension
} from '#lib/extensions/catalog.js';
import { callUpdater, hasUpdater } from './updates';

export async function fetchCatalog(): Promise<CatalogExtension[]> {
	const local = builtInCatalog(EXTENSIONS);
	if (!hasUpdater()) return local;
	const remote = parseCatalog(await callUpdater<unknown>('/catalog'), getLocale());
	return mergeCatalogWithBuiltIns(remote, local);
}
