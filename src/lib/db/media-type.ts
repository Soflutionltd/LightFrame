/**
 * LIGHTFRAME - Type réel d'un média, lu dans ses premiers octets.
 *
 * Le type annoncé par le navigateur (`file.type`) est choisi par l'expéditeur : un « image/png »
 * peut être une page HTML. Les médias étant servis depuis le domaine du site (et de l'admin),
 * seul un type reconnu ici est accepté, et c'est lui qui est enregistré.
 */

export type MediaType = { type: string; ext: string };

/** Types que `detectMediaType` reconnaît, donc les seuls qu'un média peut avoir en base. */
export const ACCEPTED_MEDIA_TYPES = [
	'image/jpeg',
	'image/png',
	'image/gif',
	'image/webp',
	'image/avif',
	'image/svg+xml',
	'video/mp4',
	'video/quicktime',
	'video/webm',
	'application/pdf'
];

const MP4_BRANDS = new Set(['isom', 'iso2', 'iso4', 'iso5', 'iso6', 'mp41', 'mp42', 'avc1', 'M4V ', 'dash']);

function ascii(bytes: Uint8Array, start: number, length: number): string {
	return String.fromCharCode(...bytes.subarray(start, start + length));
}

function startsWith(bytes: Uint8Array, signature: number[], offset = 0): boolean {
	return signature.every((byte, index) => bytes[offset + index] === byte);
}

/** SVG : texte XML dont la première balise est `<svg`, après prologue, commentaires et doctype. */
function isSvg(bytes: Uint8Array): boolean {
	const head = new TextDecoder('utf-8', { fatal: false })
		.decode(bytes.subarray(0, 4096))
		.replace(/^\uFEFF/, '')
		.replace(/<\?xml[\s\S]*?\?>/g, '')
		.replace(/<!--[\s\S]*?-->/g, '')
		.replace(/<!DOCTYPE[^>[]*(\[[\s\S]*?\])?\s*>/i, '')
		.trimStart();
	return /^<svg[\s>]/i.test(head);
}

export function detectMediaType(bytes: Uint8Array): MediaType | null {
	if (startsWith(bytes, [0xff, 0xd8, 0xff])) return { type: 'image/jpeg', ext: 'jpg' };
	if (startsWith(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return { type: 'image/png', ext: 'png' };
	if (ascii(bytes, 0, 6) === 'GIF87a' || ascii(bytes, 0, 6) === 'GIF89a') return { type: 'image/gif', ext: 'gif' };
	if (ascii(bytes, 0, 4) === 'RIFF' && ascii(bytes, 8, 4) === 'WEBP') return { type: 'image/webp', ext: 'webp' };
	if (ascii(bytes, 4, 4) === 'ftyp') {
		const brand = ascii(bytes, 8, 4);
		if (brand === 'avif' || brand === 'avis') return { type: 'image/avif', ext: 'avif' };
		if (brand === 'qt  ') return { type: 'video/quicktime', ext: 'mov' };
		if (MP4_BRANDS.has(brand)) return { type: 'video/mp4', ext: 'mp4' };
		return null;
	}
	if (startsWith(bytes, [0x1a, 0x45, 0xdf, 0xa3])) return { type: 'video/webm', ext: 'webm' };
	if (ascii(bytes, 0, 5) === '%PDF-') return { type: 'application/pdf', ext: 'pdf' };
	if (isSvg(bytes)) return { type: 'image/svg+xml', ext: 'svg' };
	return null;
}

/** En-têtes de service d'un média : aucun script ne s'exécute sur le domaine du site. */
export function mediaSecurityHeaders(contentType: string | undefined): Record<string, string> {
	const type = (contentType ?? '').split(';')[0].trim().toLowerCase();
	// La visionneuse PDF du navigateur refuse les documents « sandbox » ; elle n'exécute pas de script de la page.
	if (type === 'application/pdf') return {};
	const headers: Record<string, string> = {
		'content-security-policy': "default-src 'none'; img-src 'self' data:; media-src 'self'; style-src 'unsafe-inline'; sandbox"
	};
	if (!type.startsWith('image/') && !type.startsWith('video/')) headers['content-disposition'] = 'attachment';
	return headers;
}
