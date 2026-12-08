/**
 * LIGHTFRAME — Liaison du Durable Object des salles (pages et sites), sans dépendance au contrôle
 * d'accès : le contrôle d'accès lui-même peut prévenir une salle.
 */
import { env } from 'cloudflare:workers';
import { ROOM_HEADERS, SITE_ROOM_HOST } from './room-headers';

/**
 * Liaison des salles, ou `null` : absente, ou coupée par `PAGE_ROOMS_DISABLED = "1"`.
 * Une version qui a introduit un Durable Object ne se remet pas en arrière chez Cloudflare :
 * cette variable est le moyen de revenir à l'enregistrement classique sans redéployer l'ancien code.
 */
export function rooms(): DurableObjectNamespace | null {
	return env.PAGE_ROOMS && env.PAGE_ROOMS_DISABLED !== '1' ? env.PAGE_ROOMS : null;
}

/** Salle d'un site : une instance du même Durable Object, nommée `site:<id>`. */
export function siteRoomStub(siteId: string): DurableObjectStub | null {
	const namespace = rooms();
	return namespace ? namespace.get(namespace.idFromName(`site:${siteId}`)) : null;
}

/** Un assistant vient d'agir sur le site : les onglets ouverts relisent la liste des assistants actifs. */
export async function announceAssistants(siteId: string): Promise<void> {
	const stub = siteRoomStub(siteId);
	if (!stub) return;
	const response = await stub.fetch(`https://${SITE_ROOM_HOST}/assistants`, { method: 'POST', headers: { [ROOM_HEADERS.site]: siteId } });
	if (!response.ok) throw new Error(`Salle du site : réponse ${response.status} sur /assistants`);
}
