/**
 * LIGHTFRAME — Bibliothèque des extensions : lecture de la réponse du service central (`GET /catalog`)
 * ou de l'annuaire public (`EXTENSION_CATALOG_URL`).
 *
 * Une extension intégrée que ce code connaît (`EXTENSIONS`) s'installe en l'activant ;
 * une extension satellite approuvée avec `manifestUrl` s'installe en un clic via son manifeste ;
 * une extension `coming_soon` apparaît dans la feuille de route officielle.
 */

import type { Locale } from '#lib/i18n.js';
import { m } from '#lib/paraglide/messages.js';

export const CATALOG_CATEGORIES = ['commerce', 'payments', 'marketing', 'operations', 'vertical', 'community'] as const;
export type CatalogCategory = (typeof CATALOG_CATEGORIES)[number];

export const CATALOG_TRUST_TIERS = ['official', 'verified', 'community'] as const;
export type CatalogTrustTier = (typeof CATALOG_TRUST_TIERS)[number];

export type CatalogExtensionKind = 'builtin' | 'satellite';
export type CatalogExtensionStatus = 'available' | 'coming_soon';

export interface CatalogExtensionSignature {
	algorithm: 'Ed25519';
	keyId: string;
	signedAt: string;
	value: string;
}

export interface CatalogExtension {
	id: string;
	author: string;
	featured: boolean;
	recommended: boolean;
	name: string;
	description: string;
	category?: CatalogCategory;
	kind?: CatalogExtensionKind;
	trustTier?: CatalogTrustTier;
	status?: CatalogExtensionStatus;
	manifestUrl?: string;
	docsUrl?: string;
	version?: string;
	permissions?: string[];
	signature?: CatalogExtensionSignature;
	ratingAvg?: number;
	ratingCount?: number;
	activeInstalls?: number;
	totalDownloads?: number;
}

const ID_RE = /^[a-z0-9](?:[a-z0-9-]{0,62}[a-z0-9])?$/;
const VALID_CATEGORIES: ReadonlySet<string> = new Set(CATALOG_CATEGORIES);
const VALID_TIERS: ReadonlySet<string> = new Set(CATALOG_TRUST_TIERS);

export function isCatalogId(value: unknown): value is string {
	return typeof value === 'string' && ID_RE.test(value);
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function optionalHttpsUrl(value: unknown): string | undefined {
	if (typeof value !== 'string') return undefined;
	const trimmed = value.trim();
	if (!trimmed || trimmed.length > 500) return undefined;
	try {
		const parsed = new URL(trimmed);
		return parsed.protocol === 'https:' ? parsed.toString() : undefined;
	} catch {
		return undefined;
	}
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

		const category = typeof entry.category === 'string' && VALID_CATEGORIES.has(entry.category)
			? (entry.category as CatalogCategory)
			: undefined;
		const kind: CatalogExtensionKind | undefined =
			entry.kind === 'satellite' || entry.kind === 'builtin' ? entry.kind : undefined;
		const trustTier = typeof entry.trustTier === 'string' && VALID_TIERS.has(entry.trustTier)
			? (entry.trustTier as CatalogTrustTier)
			: undefined;
		const status: CatalogExtensionStatus | undefined =
			entry.status === 'coming_soon' || entry.status === 'available' ? entry.status : undefined;
		const manifestUrl = optionalHttpsUrl(entry.manifestUrl);
		const docsUrl = optionalHttpsUrl(entry.docsUrl);
		const version = typeof entry.version === 'string' && entry.version.trim() ? entry.version.trim().slice(0, 32) : undefined;
		const permissions = Array.isArray(entry.permissions)
			? entry.permissions.filter((p): p is string => typeof p === 'string' && p.trim().length > 0).slice(0, 20)
			: undefined;
		let signature: CatalogExtensionSignature | undefined;
		if (
			isRecord(entry.signature) &&
			entry.signature.algorithm === 'Ed25519' &&
			typeof entry.signature.keyId === 'string' &&
			typeof entry.signature.signedAt === 'string' &&
			typeof entry.signature.value === 'string' &&
			entry.signature.keyId.trim() &&
			entry.signature.value.trim()
		) {
			signature = {
				algorithm: 'Ed25519',
				keyId: entry.signature.keyId.trim(),
				signedAt: entry.signature.signedAt.trim(),
				value: entry.signature.value.trim()
			};
		}

		const ratingAvg =
			typeof entry.ratingAvg === 'number' && Number.isFinite(entry.ratingAvg) && entry.ratingAvg >= 1 && entry.ratingAvg <= 5
				? Math.round(entry.ratingAvg * 10) / 10
				: undefined;
		const ratingCount =
			typeof entry.ratingCount === 'number' && Number.isInteger(entry.ratingCount) && entry.ratingCount > 0
				? entry.ratingCount
				: undefined;
		const activeInstalls =
			typeof entry.activeInstalls === 'number' && Number.isInteger(entry.activeInstalls) && entry.activeInstalls >= 0
				? entry.activeInstalls
				: undefined;
		const totalDownloads =
			typeof entry.totalDownloads === 'number' && Number.isInteger(entry.totalDownloads) && entry.totalDownloads >= 0
				? entry.totalDownloads
				: undefined;

		return {
			id,
			author,
			featured,
			recommended,
			name,
			description,
			...(category ? { category } : {}),
			...(kind ? { kind } : {}),
			...(trustTier ? { trustTier } : {}),
			...(status ? { status } : {}),
			...(manifestUrl ? { manifestUrl } : {}),
			...(docsUrl ? { docsUrl } : {}),
			...(version ? { version } : {}),
			...(permissions && permissions.length > 0 ? { permissions } : {}),
			...(signature ? { signature } : {}),
			...(ratingAvg !== undefined ? { ratingAvg } : {}),
			...(ratingCount !== undefined ? { ratingCount } : {}),
			...(activeInstalls !== undefined ? { activeInstalls } : {}),
			...(totalDownloads !== undefined ? { totalDownloads } : {})
		};
	});
}

export interface BuiltInExtensionEntry {
	id: string;
	name: string;
	description: string;
}

const BUILTIN_CATEGORIES: Record<string, CatalogCategory> = {
	shop: 'commerce',
	gallery: 'vertical',
	appstats: 'vertical'
};

/** Construit un catalogue local pour les instances auto-hébergées sans service central. */
export function builtInCatalog(extensions: readonly BuiltInExtensionEntry[]): CatalogExtension[] {
	return extensions.map((ext) => ({
		id: ext.id,
		author: 'Lightframe',
		featured: true,
		recommended: true,
		name: ext.name,
		description: ext.description,
		category: BUILTIN_CATEGORIES[ext.id] ?? 'operations',
		kind: 'builtin',
		trustTier: 'official',
		status: 'available'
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
