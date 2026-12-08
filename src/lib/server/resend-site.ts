/**
 * LIGHTFRAME — Resend connecté : ce qui dépend du site (secret de l'instance, nom, domaine d'envoi).
 */
import { env } from 'cloudflare:workers';
import type { D1Like } from '#lib/db/d1-adapter.js';
import { zoneApex } from '#lib/server/domain-dns.js';
import { writeMailRecords } from '#lib/server/domains.js';
import { setupDomain, type ResendConnection } from '#lib/server/resend-connect.js';

/** Secret qui chiffre les jetons ; null s'il manque (la connexion est alors impossible). */
export function instanceSecret(): string | null {
	const secret = env.BETTER_AUTH_SECRET;
	return typeof secret === 'string' && secret.length >= 32 ? secret : null;
}

/** Adresse provisoire ou locale : pas un domaine d'envoi. */
function isProvisional(hostname: string): boolean {
	return hostname === 'localhost' || hostname.endsWith('.workers.dev') || hostname.endsWith('.pages.dev') || /^[\d.]+$/.test(hostname);
}

/**
 * Domaine d'envoi du site : la racine de son domaine personnalisé, sinon celle de l'adresse par
 * laquelle le propriétaire administre le site. Null sur une adresse provisoire.
 */
export async function sendingDomain(db: D1Like, siteId: string, requestHost: string): Promise<string | null> {
	const site = await db.prepare('SELECT custom_domain FROM sites WHERE id = ?').bind(siteId).first<{ custom_domain: string | null }>();
	const candidates = [site?.custom_domain ? new URL(site.custom_domain).hostname : null, requestHost].filter(
		(host): host is string => Boolean(host) && !isProvisional(host as string)
	);
	for (const host of candidates) {
		try {
			return (await zoneApex(host.replace(/^www\./, ''))).apex;
		} catch {
			// Nom sans DNS public : on essaie le suivant.
		}
	}
	return null;
}

/** Déclare le domaine d'envoi chez Resend et écrit ses DNS quand le site en a la main. */
export async function setupSiteDomain(db: D1Like, secret: string, siteId: string, requestHost: string): Promise<ResendConnection | null> {
	const domain = await sendingDomain(db, siteId, requestHost);
	if (!domain) return null;
	return setupDomain(db, secret, domain, (name, records) => writeMailRecords(db, siteId, name, records));
}
