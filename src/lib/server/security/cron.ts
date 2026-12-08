/**
 * LIGHTFRAME - Sécurité : lancement du contrôle automatique.
 *
 * Le déclencheur horaire du Worker (`scheduled`, ajouté par scripts/postbuild.mjs) appelle la
 * route interne avec un jeton dérivé du secret de l'instance : la route n'existe pas pour qui
 * ne le connaît pas.
 */
import { env } from 'cloudflare:workers';
import { getServerD1 } from '#lib/db/server.js';
import { domainsAvailable, watchDomain } from '#lib/server/domains.js';
import { isEmailConfigured, sendSecurityAlertEmail } from '#lib/server/email.js';
import { keepAlive as keepResendAlive } from '#lib/server/resend-connect.js';
import { isSiteInstance } from '#lib/server/site-loader.js';
import type { ScanFinding } from '#lib/types/security.js';
import { securityDb } from './events.js';
import { runSecurityScan, type ScanSite } from './scan.js';

/** Même calcul que `cronToken` de scripts/postbuild.mjs : SHA-256 hexadécimal de « lf-cron: » + secret. */
export async function cronToken(secret: string): Promise<string> {
	const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`lf-cron:${secret}`));
	return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

export async function isCronRequest(request: Request): Promise<boolean> {
	const secret = env.BETTER_AUTH_SECRET;
	const received = request.headers.get('x-lf-cron');
	if (typeof secret !== 'string' || secret.length < 32 || !received) return false;
	const expected = await cronToken(secret);
	if (received.length !== expected.length) return false;
	// Comparaison en temps constant : la durée ne dit pas combien de caractères sont justes.
	let difference = 0;
	for (let index = 0; index < expected.length; index += 1) {
		difference |= expected.charCodeAt(index) ^ received.charCodeAt(index);
	}
	return difference === 0;
}

/** Contrôle d'un site ou de tous ceux de l'instance ; null sans base D1. */
export async function scanSites(source: 'schedule' | 'manual', siteId?: string): Promise<Map<string, ScanFinding[]> | null> {
	const content = getServerD1();
	const auth = securityDb();
	if (!content || !auth) return null;
	const query = siteId
		? content.prepare('SELECT id, name, user_id FROM sites WHERE id = ?').bind(siteId)
		: content.prepare('SELECT id, name, user_id FROM sites');
	const sites = (await query.all<ScanSite>()).results ?? [];
	const extraFindings = new Map<string, ScanFinding[]>();
	if (domainsAvailable()) {
		for (const site of sites) extraFindings.set(site.id, await watchDomain(content, site.id));
	}
	// Compte Resend connecté : autorisation renouvelée avant ses 60 jours, retrait signalé au propriétaire.
	const secret = env.BETTER_AUTH_SECRET;
	if (isSiteInstance() && typeof secret === 'string' && secret.length >= 32 && (await keepResendAlive(content, secret))) {
		for (const site of sites) {
			extraFindings.set(site.id, [...(extraFindings.get(site.id) ?? []), { key: 'resend-revoked', level: 'critical', code: 'resend_revoked', params: {} }]);
		}
	}
	return runSecurityScan({
		content,
		auth,
		sites,
		source,
		includeAnonymous: isSiteInstance(),
		sendAlert: await isEmailConfigured(env)
			? ({ to, locale, siteName, findings }) => sendSecurityAlertEmail({ to, locale, siteName, findings, env })
			: null,
		extraFindings
	});
}
