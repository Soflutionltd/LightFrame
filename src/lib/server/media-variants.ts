/**
 * LIGHTFRAME — Tailles réduites d'une image, reçues du navigateur.
 *
 * Le formulaire porte `width` et `height` (dimensions de l'original) et un fichier par taille
 * réduite, dans le champ `variant_<largeur>`. Les valeurs sont revérifiées au stockage.
 */
import { VARIANT_WIDTHS } from '#lib/utils/responsive-image.js';
import type { MediaVariantsInput } from '#lib/db/types.js';

/** `null` quand le formulaire n'annonce pas de dimensions (envoi sans traitement d'image). */
export function readVariantsForm(form: FormData): MediaVariantsInput | null {
	const width = Number(form.get('width'));
	const height = Number(form.get('height'));
	if (!form.has('width') || !form.has('height')) return null;
	const variants: MediaVariantsInput['variants'] = [];
	for (const candidate of VARIANT_WIDTHS) {
		const file = form.get(`variant_${candidate}`);
		if (file instanceof File && file.size > 0) variants.push({ width: candidate, file });
	}
	return { width, height, variants };
}
