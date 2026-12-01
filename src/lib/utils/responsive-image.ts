/**
 * LIGHTFRAME — Images servies à la bonne taille.
 *
 * Une image de la médiathèque existe en plusieurs largeurs. Les blocs écrivent `srcset` et
 * `sizes` pour que le navigateur prenne la plus petite qui suffit, et `width` / `height` pour
 * qu'il réserve la place avant le chargement. Module partagé par le serveur, l'admin et les blocs.
 */

/**
 * Largeurs réduites fabriquées pour une image, de la plus petite à la plus grande. Un pas de
 * 400 px : mesuré sur un site réel, l'échelle 480 / 960 / 1600 laissait la plupart des écrans
 * sur l'original (28 % de poids en moins), celle-ci en retire environ la moitié.
 */
export const VARIANT_WIDTHS = [400, 800, 1200, 1600] as const;

/**
 * Numéro de l'échelle ci-dessus, enregistré avec les dimensions de chaque image. Une image
 * mesurée avec une autre échelle est proposée de nouveau au retraitement.
 */
export const VARIANT_LADDER = 2;

/** Une taille réduite ne vaut la peine que si elle est nettement plus étroite que l'original. */
const MIN_GAIN = 0.85;

export interface ImageVariant {
	width: number;
	url: string;
}

export interface ImageMeta {
	width: number;
	height: number;
	variants: ImageVariant[];
	/** Échelle de largeurs utilisée ; absente pour une image mesurée avant qu'elle soit notée. */
	ladder?: number;
}

/** Images d'une page, par adresse telle qu'écrite dans le contenu. */
export type ImageManifest = Record<string, ImageMeta>;

export interface ResponsiveAttributes {
	width?: number;
	height?: number;
	srcset?: string;
	sizes?: string;
}

/** Largeurs réduites utiles pour un original de cette largeur. */
export function variantWidthsFor(width: number): number[] {
	return VARIANT_WIDTHS.filter((candidate) => candidate <= width * MIN_GAIN);
}

/**
 * Clé de stockage d'une taille réduite : `site/uuid.webp` donne `site/uuid.w480.<marque>.avif`.
 * La marque change à chaque fabrication : ces fichiers sont servis avec un cache d'un an, une
 * image remplacée ne doit donc jamais reprendre l'adresse d'une ancienne taille réduite.
 */
export function variantKey(originalKey: string, width: number, stamp: string, ext: string): string {
	return `${originalKey.replace(/\.[^./]+$/, '')}.w${width}.${stamp}.${ext}`;
}

function isPositiveInt(value: unknown): value is number {
	return typeof value === 'number' && Number.isInteger(value) && value > 0;
}

/** Lit `dimensions` et `variants` tels que stockés (texte JSON ou objet) ; `null` si inexploitable. */
export function parseImageMeta(dimensions: unknown, variants: unknown): ImageMeta | null {
	const size = parseJson(dimensions) as { width?: unknown; height?: unknown; ladder?: unknown } | null;
	if (!size || !isPositiveInt(size.width) || !isPositiveInt(size.height)) return null;
	const list = parseJson(variants);
	const kept: ImageVariant[] = [];
	if (Array.isArray(list)) {
		for (const entry of list as Array<{ width?: unknown; url?: unknown }>) {
			if (entry && isPositiveInt(entry.width) && typeof entry.url === 'string' && entry.url) {
				kept.push({ width: entry.width, url: entry.url });
			}
		}
	}
	kept.sort((a, b) => a.width - b.width);
	const meta: ImageMeta = { width: size.width, height: size.height, variants: kept };
	if (isPositiveInt(size.ladder)) meta.ladder = size.ladder;
	return meta;
}

function parseJson(value: unknown): unknown {
	if (typeof value !== 'string') return value ?? null;
	try {
		return JSON.parse(value);
	} catch {
		return null;
	}
}

/** Attributs à poser sur `<img>` ; vide quand l'image n'est pas connue de la médiathèque. */
export function responsiveAttributes(src: string, meta: ImageMeta | undefined, sizes: string): ResponsiveAttributes {
	if (!meta) return {};
	const attributes: ResponsiveAttributes = { width: meta.width, height: meta.height };
	if (meta.variants.length === 0) return attributes;
	const candidates = [...meta.variants.map((variant) => `${variant.url} ${variant.width}w`), `${src} ${meta.width}w`];
	return { ...attributes, srcset: candidates.join(', '), sizes };
}

export function pathOf(url: string): string {
	try {
		return new URL(url, 'https://lightframe.invalid').pathname;
	} catch {
		return url;
	}
}

/** Recherche par adresse exacte, sinon par chemin (`/r2/…` et adresse complète désignent le même fichier). */
export function imageLookup(media: Array<{ url: string; meta: ImageMeta }>): (src: string) => ImageMeta | undefined {
	const byUrl = new Map<string, ImageMeta>();
	const byPath = new Map<string, ImageMeta>();
	for (const item of media) {
		byUrl.set(item.url, item.meta);
		byPath.set(pathOf(item.url), item.meta);
	}
	return (src) => byUrl.get(src) ?? byPath.get(pathOf(src));
}

const IMAGE_URL = /\.(?:avif|webp|jpe?g|png|gif)(?:[?#].*)?$/i;

/** Toutes les adresses d'image citées dans des données de page, où qu'elles soient rangées. */
export function collectImageUrls(value: unknown, found = new Set<string>()): Set<string> {
	if (typeof value === 'string') {
		if (value.length < 2048 && IMAGE_URL.test(value)) found.add(value);
	} else if (Array.isArray(value)) {
		for (const entry of value) collectImageUrls(entry, found);
	} else if (value && typeof value === 'object') {
		for (const entry of Object.values(value)) collectImageUrls(entry, found);
	}
	return found;
}

/** Images connues parmi celles que citent ces données. */
export function manifestFor(data: unknown, lookup: (src: string) => ImageMeta | undefined): ImageManifest {
	const manifest: ImageManifest = {};
	for (const url of collectImageUrls(data)) {
		const meta = lookup(url);
		if (meta) manifest[url] = meta;
	}
	return manifest;
}
