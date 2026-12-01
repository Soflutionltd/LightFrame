/**
 * LIGHTFRAME — Bibliothèque des extensions, demandée au service central.
 */

import { getLocale } from '#lib/i18n.js';
import { parseCatalog, type CatalogExtension } from '#lib/extensions/catalog.js';
import { callUpdater } from './updates';

export async function fetchCatalog(): Promise<CatalogExtension[]> {
	return parseCatalog(await callUpdater<unknown>('/catalog'), getLocale());
}
