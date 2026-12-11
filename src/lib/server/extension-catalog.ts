/**
 * LIGHTFRAME — Bibliothèque des extensions :
 * Fusionne (1) le service central en flotte (`UPDATER /catalog`), (2) l'annuaire public optionnel
 * du Hub (`EXTENSION_CATALOG_URL`, contenant les extensions satellites approuvées par Soflution),
 * et (3) les extensions intégrées locales (instances auto-hébergées).
 */

import { getLocale } from '#lib/i18n.js';
import { EXTENSIONS } from '#lib/extensions/index.js';
import {
	builtInCatalog,
	mergeCatalogWithBuiltIns,
	parseCatalog,
	type CatalogExtension
} from '#lib/extensions/catalog.js';
import { getEnvString } from './platform.js';
import { callUpdater, hasUpdater } from './updates';

async function fetchPublicDirectory(url: string, locale: ReturnType<typeof getLocale>): Promise<CatalogExtension[]> {
	const controller = new AbortController();
	const timer = setTimeout(() => controller.abort(), 5000);
	try {
		const res = await fetch(url, {
			headers: { accept: 'application/json', 'user-agent': 'LightFrame-Catalog/1.0' },
			signal: controller.signal
		});
		if (!res.ok) return [];
		const body: unknown = await res.json();
		return parseCatalog(body, locale);
	} catch {
		return [];
	} finally {
		clearTimeout(timer);
	}
}

export async function fetchCatalog(): Promise<CatalogExtension[]> {
	const locale = getLocale();
	const local = builtInCatalog(EXTENSIONS);
	let merged: CatalogExtension[] = local;

	if (hasUpdater()) {
		const remote = parseCatalog(await callUpdater<unknown>('/catalog'), locale);
		merged = mergeCatalogWithBuiltIns(remote, local);
	}

	const directoryUrl = getEnvString('EXTENSION_CATALOG_URL');
	if (directoryUrl) {
		const approved = await fetchPublicDirectory(directoryUrl, locale);
		if (approved.length > 0) {
			merged = mergeCatalogWithBuiltIns(approved, merged);
		}
	}

	return merged;
}
