/**
 * LIGHTFRAME — Messages entre l'éditeur et l'aperçu affiché dans son cadre.
 *
 * Le cadre charge la vraie page publique en mode aperçu : mêmes composants,
 * mêmes styles, vraie largeur d'écran. Les deux documents sont de la même
 * origine ; chaque côté ignore tout message d'une autre origine.
 */
import type { Block } from '#lib/types/index.js';

/** Paramètre d'URL qui active le pont avec l'éditeur dans la page publique. */
export const EMBED_PARAM = 'lf-embed';

/**
 * Nom du cadre où l'aperçu montre le site, sous sa barre. La page s'y reconnaît à ce nom, gardé
 * d'une page à l'autre : elle y reste un aperçu complet (en direct, commentaires), contrairement
 * au cadre de l'éditeur.
 */
export const DEVICE_FRAME_NAME = 'lf-device';

/** Classe posée sur la page du cadre quand il simule une tablette ou un mobile : pas de barre de défilement. */
export const NARROW_FRAME_CLASS = 'lf-narrow-frame';

/** Paramètre d'URL des captures d'écran : l'aperçu seul, sans barre ni cadre. */
export const BARE_PARAM = 'lf-bare';

/** Cadre de l'aperçu → fenêtre qui le porte. */
export type DeviceFrameMessage =
	/** Le brouillon est-il suivi en direct. */
	| { type: 'lf:device-live'; connected: boolean }
	/**
	 * Page affichée dans le cadre, à chaque navigation et à chaque changement de son brouillon
	 * (`change` augmente) : la fenêtre en prend l'adresse et le titre. `editable` : la personne est
	 * membre du site et la page est dans sa langue principale, la seule qui s'écrit.
	 */
	| { type: 'lf:device-page'; href: string; title: string; pageId: string; editable: boolean; change: number };

/** `edit` : clic = sélection, liens neutralisés. `preview` : site utilisable normalement. */
export type FrameMode = 'edit' | 'preview';

export type BlockAction = 'moveUp' | 'moveDown' | 'duplicate' | 'delete';
export type DropPosition = 'before' | 'after' | 'inside';

/** Bloc qu'une autre personne a sélectionné, à entourer à sa couleur. */
export interface PeerMark {
	blockId: string;
	name: string;
	/** Couleur CSS de la personne. */
	color: string;
}

/** Éditeur → cadre */
export type ToFrameMessage =
	| { type: 'lf:blocks'; blocks: Block[] }
	| {
			type: 'lf:selection';
			selectedId: string | null;
			hoveredId: string | null;
			mode: FrameMode;
			peers: PeerMark[];
	  };

/** Cadre → éditeur */
export type FromFrameMessage =
	| { type: 'lf:ready' }
	| { type: 'lf:select'; id: string | null }
	| { type: 'lf:hover'; id: string | null }
	| { type: 'lf:action'; action: BlockAction; id: string }
	/** `payload` : données brutes du glisser (widget du panneau ou bloc déplacé). */
	| { type: 'lf:drop'; payload: string; targetId: string | null; position: DropPosition };

export function isFrameMessage<T extends { type: string }>(data: unknown): data is T {
	return (
		typeof data === 'object' &&
		data !== null &&
		typeof (data as { type?: unknown }).type === 'string' &&
		(data as { type: string }).type.startsWith('lf:')
	);
}

/** Types MIME posés par le panneau de widgets et par le déplacement de blocs. */
export const DRAG_TYPES = ['application/x-lf-block', 'widget', 'text/plain'] as const;
