/**
 * LIGHTFRAME — Optimisation des images à l'envoi, dans le navigateur.
 *
 * Une photo JPEG ou PNG est réduite à 2560 px sur son plus grand côté, puis convertie en AVIF si
 * le navigateur sait l'encoder, sinon en WebP. Le travail se fait chez la personne qui envoie :
 * rien à installer sur le serveur, quel que soit l'hébergement. Le fichier d'origine est gardé
 * quand la conversion n'apporte rien (format non pris en charge, fichier pas plus léger).
 * GIF (animations), SVG, WebP et AVIF partent tels quels.
 *
 * `buildVariants` fabrique ensuite les tailles réduites de toute image que le navigateur sait
 * décoder (WebP et AVIF compris), pour que chaque écran reçoive un fichier à sa mesure.
 */

import { variantWidthsFor } from './responsive-image.js';

export const MAX_EDGE = 2560;
const QUALITY = { 'image/avif': 0.6, 'image/webp': 0.82 } as const;
/** Tailles réduites : un peu plus compressées, l'écart ne se voit pas à ces dimensions. */
const VARIANT_QUALITY = { 'image/avif': 0.55, 'image/webp': 0.75 } as const;
const CONVERTIBLE = new Set(['image/jpeg', 'image/png']);

type Target = keyof typeof QUALITY;

export interface OptimizedImage {
	file: File;
	/** Format obtenu, ou null quand le fichier d'origine est gardé. */
	converted: Target | null;
}

/** Dimensions réduites pour que le plus grand côté ne dépasse pas `max`. */
export function fitWithin(width: number, height: number, max = MAX_EDGE): { width: number; height: number } {
	const scale = Math.min(1, max / Math.max(width, height));
	return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

/** Nom du fichier avec l'extension du nouveau format. */
export function renamed(name: string, type: Target): string {
	const base = name.replace(/\.[^./\\]+$/, '') || 'image';
	return `${base}.${type === 'image/avif' ? 'avif' : 'webp'}`;
}

async function encode(
	bitmap: ImageBitmap,
	size: { width: number; height: number },
	type: Target,
	quality: Record<Target, number> = QUALITY
): Promise<Blob | null> {
	const canvas = new OffscreenCanvas(size.width, size.height);
	const context = canvas.getContext('2d');
	if (!context) return null;
	context.drawImage(bitmap, 0, 0, size.width, size.height);
	try {
		const blob = await canvas.convertToBlob({ type, quality: quality[type] });
		// Un navigateur qui ne sait pas encoder ce format rend du PNG : on l'écarte.
		return blob.type === type ? blob : null;
	} catch {
		return null;
	}
}

export async function optimizeImage(file: File): Promise<OptimizedImage> {
	if (!CONVERTIBLE.has(file.type) || typeof createImageBitmap !== 'function' || typeof OffscreenCanvas === 'undefined') {
		return { file, converted: null };
	}
	let bitmap: ImageBitmap;
	try {
		bitmap = await createImageBitmap(file);
	} catch {
		return { file, converted: null };
	}
	try {
		const size = fitWithin(bitmap.width, bitmap.height);
		const resized = size.width !== bitmap.width;
		for (const type of ['image/avif', 'image/webp'] as const) {
			const blob = await encode(bitmap, size, type);
			if (blob && (blob.size < file.size || resized)) {
				return { file: new File([blob], renamed(file.name, type), { type, lastModified: file.lastModified }), converted: type };
			}
		}
		return { file, converted: null };
	} finally {
		bitmap.close();
	}
}

export interface BuiltVariants {
	/** Dimensions de l'image envoyée. */
	width: number;
	height: number;
	variants: Array<{ width: number; file: File }>;
}

/** Formats dont on fabrique des tailles réduites : ni animation (GIF) ni dessin vectoriel (SVG). */
const RESIZABLE = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/avif']);

export function canResize(type: string): boolean {
	return RESIZABLE.has(type);
}

/**
 * Dimensions de l'image et ses tailles réduites, en AVIF si le navigateur sait l'encoder, sinon
 * en WebP. `null` quand l'image ne peut pas être lue ici : elle part alors sans tailles réduites.
 */
export async function buildVariants(source: Blob, name = 'image'): Promise<BuiltVariants | null> {
	if (!RESIZABLE.has(source.type) || typeof createImageBitmap !== 'function' || typeof OffscreenCanvas === 'undefined') {
		return null;
	}
	let bitmap: ImageBitmap;
	try {
		bitmap = await createImageBitmap(source);
	} catch {
		return null;
	}
	try {
		const { width, height } = bitmap;
		const variants: BuiltVariants['variants'] = [];
		for (const target of variantWidthsFor(width)) {
			const size = { width: target, height: Math.max(1, Math.round((height * target) / width)) };
			for (const type of ['image/avif', 'image/webp'] as const) {
				const blob = await encode(bitmap, size, type, VARIANT_QUALITY);
				if (!blob) continue;
				// Une taille réduite plus lourde que l'original ne sert à rien.
				if (blob.size < source.size) variants.push({ width: target, file: new File([blob], renamed(name, type), { type }) });
				break;
			}
		}
		return { width, height, variants };
	} finally {
		bitmap.close();
	}
}

/** Ajoute au formulaire d'envoi les champs lus par le serveur (`readVariantsForm`). */
export function appendVariants(form: FormData, built: BuiltVariants | null): void {
	if (!built) return;
	form.set('width', String(built.width));
	form.set('height', String(built.height));
	for (const variant of built.variants) form.set(`variant_${variant.width}`, variant.file);
}
