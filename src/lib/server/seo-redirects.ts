/**
 * LIGHTFRAME — Redirections appliquées aux adresses publiques qui répondent 404.
 */
import type { RequestEvent } from '@sveltejs/kit';
import { waitUntil } from 'cloudflare:workers';
import { getServerD1 } from '#lib/db/server.js';
import {
	findRedirect,
	isReserved,
	normalizePath,
	recordNotFound,
	recordRedirectHit,
	shouldLogNotFound
} from '#lib/db/redirects.js';
import { resolvePrimarySite } from '#lib/server/site-loader.js';

/** Page du site d'où vient le lien cassé, ou seulement le domaine pour un site tiers. */
function referrerLabel(event: RequestEvent): string | null {
	const raw = event.request.headers.get('referer');
	if (!raw) return null;
	try {
		const referrer = new URL(raw);
		if (referrer.host === event.url.host) return referrer.pathname.slice(0, 300);
		return referrer.hostname.slice(0, 200);
	} catch {
		return null;
	}
}

function defer(task: Promise<unknown>): void {
	waitUntil(task.catch(() => undefined));
}

/** Réponse de redirection si l'adresse en a une ; sinon l'adresse est notée comme introuvable. */
export async function redirectNotFound(event: RequestEvent): Promise<Response | null> {
	if (event.request.method !== 'GET' && event.request.method !== 'HEAD') return null;
	const db = getServerD1();
	if (!db) return null;

	let path: string;
	try {
		path = normalizePath(event.url.pathname);
	} catch {
		return null;
	}
	if (isReserved(path)) return null;

	const site = await resolvePrimarySite();
	if (!site) return null;

	const match = await findRedirect(db, site.id, path);
	if (!match) {
		if (shouldLogNotFound(path)) {
			defer(recordNotFound(db, site.id, path, referrerLabel(event)));
		}
		return null;
	}

	defer(recordRedirectHit(db, match.id));
	const keepsQuery = match.to_path.startsWith('/') && !match.to_path.includes('?') && event.url.search;
	return new Response(null, {
		status: match.status_code,
		headers: {
			Location: keepsQuery ? `${match.to_path}${event.url.search}` : match.to_path,
			// Une 301 sans durée reste en cache dans le navigateur : la supprimer n'aurait plus d'effet.
			'Cache-Control': match.status_code === 301 ? 'public, max-age=3600' : 'no-store'
		}
	});
}
