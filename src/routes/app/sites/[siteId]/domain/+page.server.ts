/**
 * LIGHTFRAME - Domaine du site (propriétaire seulement) : connexion par serveurs de noms ou par
 * CNAME, bascule de l'ancien site, déconnexion et surveillance. Hors flotte, contrôles en direct
 * du domaine sur lequel le site est servi, en lecture seule.
 */
import { fail, type RequestEvent } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { getServerD1 } from '#lib/db/server.js';
import { m } from '#lib/paraglide/messages.js';
import {
	connectDomain,
	disconnectDomain,
	domainsAvailable,
	fetchDomainCapabilities,
	getSiteDomain,
	importZoneFile,
	refreshDomain,
	switchDomain
} from '#lib/server/domains.js';
import { recordSecurityEvent, requestContext, securityDb } from '#lib/server/security/events.js';
import { checkDomainHealth, publicHostname } from '#lib/server/domain-health.js';
import { requireSiteAccess } from '#lib/server/site-access.js';
import { isSiteInstance } from '#lib/server/site-loader.js';
import type { DomainCapabilities, DomainMethod } from '#lib/types/domains.js';

const ZONE_FILE_MAX_BYTES = 256_000;

export const load: PageServerLoad = async ({ params, locals, url }) => {
	const { site } = await requireSiteAccess({ locals }, params.siteId, 'owner');
	if (!domainsAvailable()) {
		if (!isSiteInstance()) return { available: false as const, reason: m.domain_reason_demo() };
		// Hors flotte : rien ne se change d'ici, mais le propriétaire voit son domaine et son état.
		const found = publicHostname(site, url);
		return {
			available: false as const,
			reason: null,
			outside: {
				hostname: found?.hostname ?? null,
				source: found?.source ?? null,
				requestHost: url.host,
				// Promesse envoyée en flux : la page s'affiche tout de suite, les contrôles suivent.
				health: found ? checkDomainHealth(found.hostname) : null
			}
		};
	}
	const db = getServerD1();
	if (!db) return { available: false as const, reason: m.domain_reason_no_db() };

	let capabilities: DomainCapabilities | null = null;
	let capabilitiesError: string | null = null;
	try {
		capabilities = await fetchDomainCapabilities();
	} catch (error) {
		capabilitiesError = error instanceof Error ? error.message : String(error);
	}
	return {
		available: true as const,
		siteName: site.name,
		domain: await getSiteDomain(db, site.id),
		capabilities,
		capabilitiesError
	};
};

async function ownerAction<T>(
	event: RequestEvent<{ siteId: string }>,
	action: string,
	run: (db: NonNullable<ReturnType<typeof getServerD1>>, siteId: string, form: FormData) => Promise<T>
) {
	const { site, userId } = await requireSiteAccess({ locals: event.locals }, event.params.siteId, 'owner');
	const db = getServerD1();
	if (!db || !domainsAvailable()) return fail(503, { message: m.domain_err_unavailable() });
	const form = await event.request.formData();
	try {
		await run(db, site.id, form);
	} catch (error) {
		return fail(400, { message: error instanceof Error ? error.message : String(error) });
	}
	const journal = securityDb();
	if (journal && action !== 'refresh') {
		const domain = await getSiteDomain(db, site.id);
		await recordSecurityEvent(journal, {
			kind: 'domain_changed',
			context: requestContext(event),
			siteId: site.id,
			userId,
			email: (event.locals.user as { email?: string } | undefined)?.email ?? null,
			detail: { action, hostname: domain?.hostname ?? String(form.get('hostname') ?? '') }
		});
	}
	return { done: action };
}

export const actions: Actions = {
	/** Hors flotte : relance les contrôles en direct (le chargement qui suit les refait). */
	recheck: async (event) => {
		await requireSiteAccess({ locals: event.locals }, event.params.siteId, 'owner');
		if (domainsAvailable() || !isSiteInstance()) return fail(400, { message: m.domain_err_unavailable() });
		return { done: 'recheck' };
	},
	connect: (event) =>
		ownerAction(event, 'connect', async (db, siteId, form) => {
			const method = form.get('method');
			if (method !== 'nameservers' && method !== 'cname') throw new Error(m.domain_err_method());
			await connectDomain(db, siteId, String(form.get('hostname') ?? ''), method as DomainMethod);
		}),
	refresh: (event) => ownerAction(event, 'refresh', (db, siteId) => refreshDomain(db, siteId, true)),
	import: (event) =>
		ownerAction(event, 'import', async (db, siteId, form) => {
			const file = form.get('zonefile');
			const pasted = String(form.get('zonetext') ?? '').trim();
			let bind = pasted;
			if (file instanceof File && file.size > 0) {
				if (file.size > ZONE_FILE_MAX_BYTES) throw new Error(m.domain_err_zone_heavy());
				bind = await file.text();
			}
			if (!bind.trim()) throw new Error(m.domain_err_zone_missing());
			await importZoneFile(db, siteId, bind);
		}),
	switch: (event) =>
		ownerAction(event, 'switch', async (db, siteId, form) => {
			if (form.get('confirm') !== 'on') throw new Error(m.domain_err_confirm_switch());
			await switchDomain(db, siteId);
		}),
	disconnect: (event) =>
		ownerAction(event, 'disconnect', async (db, siteId, form) => {
			if (form.get('confirm') !== 'on') throw new Error(m.domain_err_confirm_disconnect());
			await disconnectDomain(db, siteId);
		})
};
