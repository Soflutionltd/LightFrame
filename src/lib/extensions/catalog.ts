/**
 * LIGHTFRAME — Bibliothèque des extensions : lecture de la réponse du service central (`GET /catalog`).
 *
 * Une extension de la bibliothèque que ce code connaît (`EXTENSIONS`) s'installe en
 * l'activant ; une extension inconnue demande une version plus récente de Lightframe.
 */

import type { Locale } from '#lib/i18n.js';
import { m } from '#lib/paraglide/messages.js';

export interface CatalogExtension {
	id: string;
	author: string;
	featured: boolean;
	recommended: boolean;
	name: string;
	description: string;
}

const ID_RE = /^[a-z0-9](?:[a-z0-9-]{0,62}[a-z0-9])?$/;

export function isCatalogId(value: unknown): value is string {
	return typeof value === 'string' && ID_RE.test(value);
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Texte dans la langue demandée, sinon en anglais (langue de base du catalogue). */
function localized(value: unknown, locale: Locale): string | null {
	if (!isRecord(value)) return null;
	const text = value[locale] ?? value.en;
	return typeof text === 'string' && text.trim() !== '' ? text : null;
}

/** Réponse de `/catalog` validée et traduite ; lève une erreur si elle est mal formée. */
export function parseCatalog(body: unknown, locale: Locale): CatalogExtension[] {
	if (!isRecord(body) || !Array.isArray(body.extensions)) throw new Error(m.extadd_err_invalid());

	const seen = new Set<string>();
	return body.extensions.map((entry) => {
		if (!isRecord(entry)) throw new Error(m.extadd_err_invalid());
		const { id, author, featured, recommended } = entry;
		const name = localized(entry.name, locale);
		const description = localized(entry.description, locale);
		if (
			!isCatalogId(id) ||
			seen.has(id) ||
			typeof author !== 'string' ||
			typeof featured !== 'boolean' ||
			typeof recommended !== 'boolean' ||
			name === null ||
			description === null
		) {
			throw new Error(m.extadd_err_invalid());
		}
		seen.add(id);
		return { id, author, featured, recommended, name, description };
	});
}

export interface BuiltInExtensionEntry {
	id: string;
	name: string;
	description: string;
}

/** Construit un catalogue local à partir des extensions intégrées (instances auto-hébergées sans service central). */
export function builtInCatalog(extensions: readonly BuiltInExtensionEntry[]): CatalogExtension[] {
	return extensions.map((ext) => ({
		id: ext.id,
		author: 'Lightframe',
		featured: true,
		recommended: true,
		name: ext.name,
		description: ext.description
	}));
}

/** Complète le catalogue distant avec les extensions intégrées qui n'y figureraient pas encore. */
export function mergeCatalogWithBuiltIns(
	remote: readonly CatalogExtension[],
	builtIns: readonly CatalogExtension[]
): CatalogExtension[] {
	const seen = new Set(remote.map((entry) => entry.id));
	const extras = builtIns.filter((entry) => !seen.has(entry.id));
	return [...remote, ...extras];
}
