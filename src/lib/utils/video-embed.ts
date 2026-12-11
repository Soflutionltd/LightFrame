/**
 * LIGHTFRAME — Analyse sûre d'une adresse vidéo (YouTube, Vimeo ou fichier direct).
 * Retourne un descripteur normalisé pour le widget `Video` (façade légère sans script tiers).
 */

export type ParsedVideo =
	| { kind: 'youtube'; id: string; embedUrl: string; posterUrl: string }
	| { kind: 'vimeo'; id: string; embedUrl: string; posterUrl: string }
	| { kind: 'direct'; src: string }
	| null;

const YT_ID = /^[A-Za-z0-9_-]{11}$/;
const VIMEO_ID = /^\d{4,15}$/;
const DIRECT_VIDEO = /\.(?:mp4|webm|ogg)(?:[?#].*)?$/i;

export function parseVideoUrl(raw: unknown): ParsedVideo {
	if (typeof raw !== 'string') return null;
	const input = raw.trim();
	if (!input) return null;

	// Chemin local (/r2/...) pour une vidéo hébergée dans la médiathèque du site.
	if (input.startsWith('/') && !input.startsWith('//') && DIRECT_VIDEO.test(input)) {
		return { kind: 'direct', src: input };
	}

	let url: URL;
	try {
		url = new URL(input);
	} catch {
		return null;
	}
	if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;

	const host = url.hostname.toLowerCase().replace(/^www\./, '');

	if (host === 'youtu.be') {
		const id = url.pathname.replace(/^\/+/, '').split('/')[0] ?? '';
		if (YT_ID.test(id)) {
			return {
				kind: 'youtube',
				id,
				embedUrl: `https://www.youtube-nocookie.com/embed/${id}?autoplay=1&rel=0`,
				posterUrl: `https://i.ytimg.com/vi/${id}/hqdefault.jpg`
			};
		}
		return null;
	}

	if (host === 'youtube.com' || host === 'm.youtube.com' || host === 'youtube-nocookie.com') {
		const pathParts = url.pathname.replace(/^\/+/, '').split('/');
		let id = url.searchParams.get('v') ?? '';
		if (!id && (pathParts[0] === 'embed' || pathParts[0] === 'shorts' || pathParts[0] === 'live')) {
			id = pathParts[1] ?? '';
		}
		if (YT_ID.test(id)) {
			return {
				kind: 'youtube',
				id,
				embedUrl: `https://www.youtube-nocookie.com/embed/${id}?autoplay=1&rel=0`,
				posterUrl: `https://i.ytimg.com/vi/${id}/hqdefault.jpg`
			};
		}
		return null;
	}

	if (host === 'vimeo.com' || host === 'player.vimeo.com') {
		const parts = url.pathname.replace(/^\/+/, '').split('/');
		const id = parts[0] === 'video' ? (parts[1] ?? '') : (parts[0] ?? '');
		if (VIMEO_ID.test(id)) {
			return {
				kind: 'vimeo',
				id,
				embedUrl: `https://player.vimeo.com/video/${id}?autoplay=1&dnt=1`,
				posterUrl: ''
			};
		}
		return null;
	}

	if (DIRECT_VIDEO.test(url.pathname)) {
		return { kind: 'direct', src: url.href };
	}

	return null;
}
