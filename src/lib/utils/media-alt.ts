/**
 * LIGHTFRAME — Texte alternatif de la médiathèque reporté sur les blocs.
 *
 * Un bloc dont l'image n'a pas de texte alternatif reprend celui saisi dans la médiathèque
 * pour la même image. Un texte écrit dans le bloc n'est jamais remplacé.
 */
import type { Block } from '#lib/types/index.js';

export type MediaAltLookup = (src: string) => string | undefined;

function pathOf(url: string): string {
	try {
		return new URL(url, 'https://lightframe.invalid').pathname;
	} catch {
		return url;
	}
}

/** Recherche par adresse exacte, sinon par chemin (`/r2/…` et adresse complète désignent le même fichier). */
export function mediaAltLookup(media: Array<{ url: string; alt_text: string | null }>): MediaAltLookup {
	const byUrl = new Map<string, string>();
	const byPath = new Map<string, string>();
	for (const item of media) {
		const alt = item.alt_text?.trim();
		if (!alt || !item.url) continue;
		byUrl.set(item.url, alt);
		byPath.set(pathOf(item.url), alt);
	}
	return (src) => (src ? (byUrl.get(src) ?? byPath.get(pathOf(src))) : undefined);
}

const isBlank = (value: unknown) => typeof value !== 'string' || value.trim() === '';

function fillList(list: unknown, srcKey: string, lookup: MediaAltLookup): unknown {
	if (!Array.isArray(list)) return list;
	return list.map((entry) => {
		if (!entry || typeof entry !== 'object') return entry;
		const item = entry as Record<string, unknown>;
		const src = item[srcKey];
		if (typeof src !== 'string' || !isBlank(item.alt)) return entry;
		const alt = lookup(src);
		return alt ? { ...item, alt } : entry;
	});
}

function fillProps(component: string, props: Record<string, unknown>, lookup: MediaAltLookup) {
	switch (component.toLowerCase()) {
		case 'image': {
			const alt = typeof props.src === 'string' && isBlank(props.alt) ? lookup(props.src) : undefined;
			return alt ? { ...props, alt } : props;
		}
		case 'splitfeature': {
			const alt = typeof props.image === 'string' && isBlank(props.imageAlt) ? lookup(props.image) : undefined;
			return alt ? { ...props, imageAlt: alt } : props;
		}
		case 'gallery':
			return { ...props, images: fillList(props.images, 'src', lookup) };
		case 'marquee':
			return { ...props, items: fillList(props.items, 'image', lookup) };
		default:
			return props;
	}
}

export function applyMediaAlt(blocks: Block[], lookup: MediaAltLookup): Block[] {
	return blocks.map((block) => ({
		...block,
		props: fillProps(block.component ?? '', block.props ?? {}, lookup),
		...(block.children?.length ? { children: applyMediaAlt(block.children, lookup) } : {})
	}));
}
