/**
 * LIGHTFRAME — Images du site public : attributs `srcset`, `sizes`, `width`, `height` des blocs.
 *
 * La page publique dépose les images connues de la médiathèque (`setSiteImages`) ; chaque bloc
 * demande les attributs de son image avec la place qu'elle occupe à l'écran (`sizes`). Hors du
 * site public (éditeur), rien n'est déposé et les blocs gardent leur `<img>` simple.
 */
import { getContext, setContext } from 'svelte';
import { responsiveAttributes, type ImageManifest, type ResponsiveAttributes } from './responsive-image.js';

const KEY = Symbol('lightframe-site-images');

export function setSiteImages(images: () => ImageManifest): void {
	setContext(KEY, images);
}

/**
 * À appeler à l'initialisation du bloc ; la fonction rendue se lit dans le gabarit :
 * `<img src={src} {...image(src, '(max-width: 640px) 100vw, 50vw')} />`.
 */
export function siteImages(): (src: string | null | undefined, sizes: string) => ResponsiveAttributes {
	const images = getContext<(() => ImageManifest) | undefined>(KEY);
	return (src, sizes) => (src && images ? responsiveAttributes(src, images()[src], sizes) : {});
}
