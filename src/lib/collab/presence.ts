/**
 * LIGHTFRAME — Affichage des personnes : initiales, couleur, liste de noms.
 */

import { getLocale, type Locale } from '#lib/i18n.js';
import { m } from '#lib/paraglide/messages.js';
import { PEER_PALETTE, peerColor, type Peer } from './protocol';

/** Au-delà, les noms suivants sont résumés (« Maya, Matt et 2 autres personnes »). */
const NAMES_SHOWN = 2;

export function peerHex(peer: Pick<Peer, 'color'>): string {
	return PEER_PALETTE[peer.color % PEER_PALETTE.length];
}

/** Couleur d'avatar déterministe pour un identifiant de compte, identique à la présence temps réel. */
export function avatarHexFor(userId: string): string {
	return PEER_PALETTE[peerColor(userId)];
}

/** Une ou deux initiales : « Ana Martin » donne « AM », une adresse donne sa première lettre. */
export function initials(name: string): string {
	const words = name
		.split('@')[0]
		.split(/[\s._-]+/)
		.filter(Boolean);
	const letters = words.length > 1 ? [words[0], words[words.length - 1]] : words;
	return letters.map((word) => [...word][0]?.toUpperCase() ?? '').join('') || '?';
}

/** « Ana », « Ana et Noah », « Maya, Matt et 2 autres personnes », dans la langue de l'interface. */
export function formatNames(names: string[], locale: Locale = getLocale()): string {
	const shown = names.length > NAMES_SHOWN + 1 ? names.slice(0, NAMES_SHOWN) : names;
	const rest = names.length - shown.length;
	const parts = rest > 0 ? [...shown, m.editors_others({ count: rest }, { locale })] : shown;
	return new Intl.ListFormat(locale, { style: 'long', type: 'conjunction' }).format(parts);
}
