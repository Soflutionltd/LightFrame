/**
 * LIGHTFRAME — Bibliothèque de polices (catalogue Fontsource, copie dans le stockage du site).
 *
 * Le catalogue (environ 2 100 polices libres) est lu sur l'API publique de Fontsource, sans clé.
 * Installer une police copie ses fichiers woff2 dans le bucket R2 du site : le site publié les
 * sert ensuite depuis son propre domaine, sans jamais contacter Fontsource ni jsDelivr. Seul
 * l'aperçu de la recherche, dans l'administration, charge les polices depuis jsDelivr.
 *
 * Alphabets copiés : latin et latin étendu (langues d'Europe occidentale et centrale). Une police
 * variable tient en un fichier par alphabet et par style ; une police fixe, en un par graisse.
 */
import type { InstalledFont, InstalledFontFile } from '#lib/types/index.js';

const API = 'https://api.fontsource.org/v1';
const FILES_HOST = 'https://cdn.jsdelivr.net/fontsource/fonts/';
/** Alphabets copiés à l'installation, dans l'ordre où ils sont déclarés. */
export const FONT_SUBSETS = ['latin', 'latin-ext'] as const;
/** Licences qui permettent de copier et de servir les fichiers avec le site. */
const FREE_LICENSES = /^(OFL|Apache|MIT|UFL|CC0|Unlicense)/i;
/** Le forfait gratuit de Cloudflare permet 50 requêtes sortantes par appel : 2 pour les métadonnées, 40 fichiers au plus. */
const MAX_FILES = 40;
/** Six connexions simultanées au plus par appel de Worker. */
const PARALLEL_DOWNLOADS = 5;
const MAX_FILE_BYTES = 2 * 1024 * 1024;
const CATALOG_TTL_MS = 24 * 60 * 60 * 1000;
export const MAX_INSTALLED_FONTS = 20;
export const FONT_ID = /^[a-z0-9][a-z0-9-]{0,80}$/;

export const FONT_CATEGORIES = ['sans-serif', 'serif', 'display', 'handwriting', 'monospace'] as const;

/** Police du catalogue, telle que l'API la liste. */
export interface CatalogFont {
	id: string;
	family: string;
	subsets: string[];
	weights: number[];
	styles: string[];
	defSubset: string;
	variable: boolean;
	category: string;
	license: string;
}

/** Résultat de recherche envoyé à l'administration. */
export interface FontSearchResult {
	id: string;
	family: string;
	category: string;
	variable: boolean;
	weights: number[];
	/** Fichier latin droit, chargé depuis jsDelivr pour l'aperçu dans l'administration seulement. */
	previewUrl: string;
}

/** Métadonnées détaillées d'une police (`/v1/fonts/:id`). */
export interface FontMetadata extends CatalogFont {
	version: string;
	npmVersion: string;
	unicodeRange: Record<string, string>;
	variants: Record<string, Record<string, Record<string, { url: { woff2?: string } }>>>;
}

/** Axes d'une police variable (`/v1/variable/:id`). */
export interface VariableAxes {
	axes: Record<string, { min: string; max: string }>;
}

/** Fichier à copier : adresse d'origine et description dans les styles du site. */
export interface PlannedFile extends Omit<InstalledFontFile, 'url'> {
	source: string;
	/** Nom du fichier dans le stockage du site. */
	name: string;
}

/** Raison d'un refus, traduite par la route qui le renvoie. */
export type FontLibraryErrorCode = 'unknown' | 'license' | 'no_latin' | 'too_many_files' | 'upstream';

export class FontLibraryError extends Error {
	constructor(
		readonly code: FontLibraryErrorCode,
		readonly status: number
	) {
		super(code);
	}
}

let catalogCache: { at: number; fonts: CatalogFont[] } | null = null;

async function fetchJson<T>(url: string): Promise<T> {
	const response = await fetch(url, { cf: { cacheTtl: 86400, cacheEverything: true } });
	if (!response.ok) throw new FontLibraryError('upstream', 502);
	return (await response.json()) as T;
}

/** Catalogue complet, gardé 24 h en mémoire et dans le cache de Cloudflare. */
async function catalog(): Promise<CatalogFont[]> {
	if (catalogCache && Date.now() - catalogCache.at < CATALOG_TTL_MS) return catalogCache.fonts;
	const fonts = await fetchJson<CatalogFont[]>(`${API}/fonts`);
	catalogCache = { at: Date.now(), fonts };
	return fonts;
}

/** Une police est proposée si elle couvre l'alphabet latin et que sa licence permet de la copier. */
export function isInstallable(font: Pick<CatalogFont, 'subsets' | 'license'>): boolean {
	return font.subsets.includes('latin') && FREE_LICENSES.test(font.license);
}

function fold(text: string): string {
	return text
		.normalize('NFD')
		.replace(/\p{M}/gu, '')
		.toLowerCase()
		.trim();
}

/** Recherche par nom (sans accents ni casse) et catégorie ; les noms qui commencent par la saisie d'abord. */
export function searchCatalog(fonts: CatalogFont[], query: string, category: string, limit = 30): FontSearchResult[] {
	const wanted = fold(query);
	const matches = fonts.filter(
		(font) =>
			isInstallable(font) &&
			(!category || font.category === category) &&
			(!wanted || fold(font.family).includes(wanted))
	);
	const rank = (font: CatalogFont) => (wanted && fold(font.family).startsWith(wanted) ? 0 : 1);
	return matches
		.sort((a, b) => rank(a) - rank(b) || a.family.localeCompare(b.family))
		.slice(0, limit)
		.map((font) => {
			const weight = font.weights.includes(400) ? 400 : font.weights[0];
			return {
				id: font.id,
				family: font.family,
				category: font.category,
				variable: font.variable,
				weights: font.weights,
				previewUrl: `${FILES_HOST}${font.id}@latest/latin-${weight}-normal.woff2`
			};
		});
}

export async function searchFonts(query: string, category: string): Promise<FontSearchResult[]> {
	return searchCatalog(await catalog(), query.slice(0, 80), category);
}

/**
 * Fichiers à copier pour une police : un fichier variable par alphabet et style quand la police a
 * un axe de graisse, sinon un fichier par graisse.
 */
export function planFontFiles(meta: FontMetadata, axes: VariableAxes | null): PlannedFile[] {
	if (!isInstallable(meta)) throw new FontLibraryError('license', 422);
	const subsets = FONT_SUBSETS.filter((subset) => meta.subsets.includes(subset) && meta.unicodeRange[subset]);
	const files = planForSubsets(meta, axes, subsets);
	// Une police fixe aux nombreuses graisses garde au moins l'alphabet latin.
	const kept = files.length > MAX_FILES ? planForSubsets(meta, axes, ['latin']) : files;
	if (!kept.length) throw new FontLibraryError('no_latin', 422);
	if (kept.length > MAX_FILES) throw new FontLibraryError('too_many_files', 422);
	for (const file of kept) {
		if (!file.source.startsWith(FILES_HOST)) throw new FontLibraryError('upstream', 502);
	}
	return kept;
}

function planForSubsets(meta: FontMetadata, axes: VariableAxes | null, subsets: readonly string[]): PlannedFile[] {
	const styles = meta.styles.filter((style): style is 'normal' | 'italic' => style === 'normal' || style === 'italic');
	const files: PlannedFile[] = [];
	const wght = axes?.axes.wght;
	if (meta.variable && wght) {
		for (const style of styles) {
			for (const subset of subsets) {
				const name = `${subset}-wght-${style}.woff2`;
				files.push({
					subset,
					style,
					weight: `${Number(wght.min)} ${Number(wght.max)}`,
					unicodeRange: meta.unicodeRange[subset],
					source: `${FILES_HOST}${meta.id}:vf@${meta.npmVersion}/${name}`,
					name
				});
			}
		}
	} else {
		for (const weight of meta.weights) {
			for (const style of styles) {
				for (const subset of subsets) {
					const source = meta.variants[String(weight)]?.[style]?.[subset]?.url.woff2;
					if (!source) continue;
					files.push({
						subset,
						style,
						weight: String(weight),
						unicodeRange: meta.unicodeRange[subset],
						source,
						name: `${subset}-${weight}-${style}.woff2`
					});
				}
			}
		}
	}
	return files;
}

async function download(source: string): Promise<ArrayBuffer> {
	const response = await fetch(source);
	if (!response.ok) throw new FontLibraryError('upstream', 502);
	const body = await response.arrayBuffer();
	if (body.byteLength > MAX_FILE_BYTES) throw new FontLibraryError('upstream', 502);
	return body;
}

/** Dossier d'une police dans le stockage du site. */
export function fontPrefix(siteId: string, fontId: string): string {
	return `${siteId}/fonts/${fontId}/`;
}

/** Copie une police du catalogue dans le bucket du site et renvoie sa description. */
export async function installFont(bucket: R2Bucket, siteId: string, fontId: string): Promise<InstalledFont> {
	if (!FONT_ID.test(fontId)) throw new FontLibraryError('unknown', 400);
	const meta = await fetchJson<FontMetadata>(`${API}/fonts/${fontId}`);
	if (meta.id !== fontId) throw new FontLibraryError('unknown', 404);
	const axes = meta.variable ? await fetchJson<VariableAxes>(`${API}/variable/${fontId}`) : null;
	const planned = planFontFiles(meta, axes);
	const folder = `${fontPrefix(siteId, fontId)}${meta.version}/`;

	const files: InstalledFontFile[] = [];
	for (let start = 0; start < planned.length; start += PARALLEL_DOWNLOADS) {
		const batch = planned.slice(start, start + PARALLEL_DOWNLOADS);
		const bodies = await Promise.all(batch.map((file) => download(file.source)));
		await Promise.all(
			batch.map((file, index) =>
				bucket.put(`${folder}${file.name}`, bodies[index], {
					httpMetadata: { contentType: 'font/woff2', cacheControl: 'public, max-age=31536000, immutable' }
				})
			)
		);
		for (const file of batch) {
			files.push({
				subset: file.subset,
				style: file.style,
				weight: file.weight,
				unicodeRange: file.unicodeRange,
				url: `/r2/${folder}${file.name}`
			});
		}
	}
	return {
		id: meta.id,
		family: meta.family,
		category: meta.category,
		variable: Boolean(meta.variable && axes?.axes.wght),
		version: meta.version,
		files
	};
}

/** Supprime tous les fichiers d'une police du bucket du site. */
export async function deleteFontFiles(bucket: R2Bucket, siteId: string, fontId: string): Promise<void> {
	if (!FONT_ID.test(fontId)) return;
	let cursor: string | undefined;
	do {
		const listed = await bucket.list({ prefix: fontPrefix(siteId, fontId), cursor });
		if (listed.objects.length) await bucket.delete(listed.objects.map((object) => object.key));
		cursor = listed.truncated ? listed.cursor : undefined;
	} while (cursor);
}
