/**
 * LIGHTFRAME — Connexions muettes : une salle ferme celles dont le client ne dit plus rien.
 *
 * Un onglet tué (veille, réseau coupé, navigateur fermé de force) laisse parfois sa connexion
 * ouverte côté Cloudflare. Elle ne coûte rien tant que la salle dort, mais elle la garde en
 * vie dans la liste des présents et réveille la salle à chaque message des autres.
 *
 * Seul ce que le client envoie compte : ses messages, et son battement de cœur (`ping`) auquel
 * Cloudflare répond seul (horodaté par `getWebSocketAutoResponseTimestamp`). La salle n'envoie
 * jamais de ping elle-même, donc rien de ce qu'elle émet ne prolonge une connexion.
 *
 * La vérification passe par l'alarme du Durable Object, pas par `setTimeout` : une minuterie
 * empêche l'hibernation, une alarme programmée non (developers.cloudflare.com/durable-objects/
 * concepts/durable-object-lifecycle, « Hibernation can only occur if… no setTimeout/setInterval »).
 * Une alarme est facturée comme une requête : une toutes les 90 s par salle ouverte au plus.
 */

/** Sans rien venant du client depuis ce délai, la connexion est fermée. */
export const SOCKET_SILENT_MS = 90_000;
/** Écart minimal entre deux vérifications, pour ne pas réveiller la salle en rafale. */
export const SWEEP_MIN_GAP_MS = 15_000;
/** Code de fermeture d'une connexion muette (comme le 408 de HTTP) : le client se reconnecte. */
export const CLOSE_SILENT = 4408;

const ACCEPTED_PREFIX = 'at:';

/**
 * Étiquette posée à l'acceptation d'une connexion : son heure d'arrivée, qui survit à
 * l'hibernation (les étiquettes restent attachées à la connexion), contrairement à la mémoire.
 */
export function acceptedTag(now: number): string {
	return `${ACCEPTED_PREFIX}${now}`;
}

/** Heure d'arrivée lue dans les étiquettes d'une connexion, `null` si elle n'en a pas. */
export function acceptedAt(tags: string[]): number | null {
	const tag = tags.find((value) => value.startsWith(ACCEPTED_PREFIX));
	const at = tag ? Number(tag.slice(ACCEPTED_PREFIX.length)) : NaN;
	return Number.isFinite(at) ? at : null;
}

export interface SweepResult<T> {
	/** Connexions à fermer. */
	expired: T[];
	/** Heure de la prochaine vérification, `null` s'il ne reste personne. */
	nextAt: number | null;
}

/**
 * Dernière activité connue de chaque connexion. La mémoire se perd quand la salle hiberne :
 * l'horodatage du dernier ping, conservé par Cloudflare, prend alors le relais.
 */
export class SocketExpiry<T extends object> {
	private readonly seen = new WeakMap<T, number>();

	constructor(private readonly silentMs: number = SOCKET_SILENT_MS) {}

	/** Le client vient de parler (ou de se connecter). */
	touch(socket: T, at: number): void {
		this.seen.set(socket, at);
	}

	forget(socket: T): void {
		this.seen.delete(socket);
	}

	/**
	 * Trie les connexions ouvertes. `lastKnown` rend ce qui survit au sommeil de la salle : l'heure
	 * du dernier ping du client, ou à défaut de son arrivée, ou `null`. Une connexion dont on ne sait
	 * rien (ouverte avant l'étiquette d'arrivée) reçoit un délai complet à partir de maintenant.
	 */
	sweep(sockets: T[], now: number, lastKnown: (socket: T) => number | null): SweepResult<T> {
		const expired: T[] = [];
		let oldest: number | null = null;
		for (const socket of sockets) {
			const known = this.seen.get(socket);
			const pinged = lastKnown(socket);
			const last = Math.max(known ?? -Infinity, pinged ?? -Infinity);
			const lastActive = Number.isFinite(last) ? last : now;
			if (!Number.isFinite(last)) this.seen.set(socket, now);
			if (now - lastActive >= this.silentMs) {
				expired.push(socket);
				this.seen.delete(socket);
				continue;
			}
			oldest = oldest === null ? lastActive : Math.min(oldest, lastActive);
		}
		const nextAt = oldest === null ? null : Math.max(oldest + this.silentMs, now + SWEEP_MIN_GAP_MS);
		return { expired, nextAt };
	}
}
