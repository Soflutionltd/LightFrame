/**
 * LIGHTFRAME — Messages échangés entre un éditeur ouvert et la salle de sa page.
 */

import type { EditOp, RoomDoc } from './ops';

/** Une personne présente dans la page. Un même compte dans deux onglets compte deux fois. */
export interface Peer {
	clientId: string;
	userId: string;
	name: string;
	/** Rang dans la palette de présence, tiré du compte : la même personne garde sa couleur partout. */
	color: number;
	/** Bloc sélectionné, ou null. */
	block: string | null;
}


export type ClientMessage =
	/** `seq` numérote les envois de cet onglet : la salle le renvoie pour accuser réception. */
	| { type: 'edits'; seq: number; edits: EditOp[] }
	| { type: 'presence'; block: string | null };

export type ServerMessage =
	| {
			type: 'init';
			/** Change quand la salle a relu la page en base : ce qu'elle n'avait pas enregistré est perdu pour elle. */
			epoch: string;
			/** Nombre de lots d'opérations appliqués depuis `epoch`. */
			n: number;
			/** Dernier lot enregistré en base. */
			savedN: number;
			revision: number;
			doc: RoomDoc;
			peers: Peer[];
			you: Peer;
	  }
	| { type: 'edits'; epoch: string; from: string; userId: string; seq: number; n: number; edits: EditOp[] }
	| { type: 'presence'; peers: Peer[] }
	| { type: 'saved'; epoch: string; n: number; revision: number }
	| { type: 'save_failed' }
	| { type: 'published'; userId: string; by: string }
	/** Un commentaire de la page a été ajouté, réglé ou effacé : la liste est à relire. */
	| { type: 'comments' }
	| { type: 'rejected'; seq: number; reason: 'too_large' | 'invalid' };

/** Texte du battement de cœur : la salle y répond sans se réveiller. */
export const PING = 'ping';
export const PONG = 'pong';

/** Codes de fermeture propres à la salle. */
export const CLOSE_UNAUTHORIZED = 4401;
export const CLOSE_FORBIDDEN = 4403;
export const CLOSE_GONE = 4404;
/** Trop de messages : l'éditeur se reconnecte après une pause et renvoie ce qui attend. */
export const CLOSE_FLOODED = 4429;

/** Auteur des opérations venues de l'API, du MCP ou d'une restauration. */
export const SERVER_CLIENT = 'server';

/** Palette de présence : lisible sur fond clair comme sombre, texte blanc par-dessus. */
export const PEER_PALETTE = ['#0e7490', '#7c3aed', '#c2410c', '#be123c', '#15803d', '#1d4ed8', '#a16207', '#a21caf'] as const;

/** Rang de couleur stable pour un compte. */
export function peerColor(userId: string): number {
	let hash = 0;
	for (let index = 0; index < userId.length; index++) hash = (hash * 31 + userId.charCodeAt(index)) >>> 0;
	return hash % PEER_PALETTE.length;
}
