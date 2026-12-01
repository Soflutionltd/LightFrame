/**
 * LIGHTFRAME — IndexNow : prévient Bing, Yandex, Seznam, Naver (et les moteurs qui partagent
 * le protocole) dès qu'une page ou une œuvre change, au lieu d'attendre leur prochain passage.
 * Google ne lit pas IndexNow : il s'appuie sur le sitemap.
 *
 * Protocole (indexnow.org/documentation) : la clé est publiée à `/{clé}.txt`, puis un POST JSON
 * `{ host, key, keyLocation, urlList }` part vers un moteur, qui relaie aux autres.
 */
import { waitUntil } from 'cloudflare:workers';
import type { D1Like } from '#lib/db/d1-adapter.js';
import { getServerD1, getServerDb } from '#lib/db/server.js';
import { isProvisionalHost } from '#lib/server/seo.js';
import { isSiteInstance } from '#lib/server/site-loader.js';
import type { Site } from '#lib/types/index.js';

const ENDPOINT = 'https://api.indexnow.org/indexnow';
const MAX_URLS = 10_000;

export interface IndexNowState {
	key: string | null;
	lastSentAt: string | null;
	lastStatus: number | null;
	lastCount: number | null;
}

export async function indexNowState(db: D1Like, siteId: string): Promise<IndexNowState> {
	const row = await db
		.prepare(
			`SELECT indexnow_key, indexnow_last_sent_at, indexnow_last_status, indexnow_last_count
			 FROM site_seo WHERE site_id = ?`
		)
		.bind(siteId)
		.first<{
			indexnow_key: string | null;
			indexnow_last_sent_at: string | null;
			indexnow_last_status: number | null;
			indexnow_last_count: number | null;
		}>();
	return {
		key: row?.indexnow_key ?? null,
		lastSentAt: row?.indexnow_last_sent_at ?? null,
		lastStatus: row?.indexnow_last_status ?? null,
		lastCount: row?.indexnow_last_count ?? null
	};
}

function generateKey(): string {
	const bytes = crypto.getRandomValues(new Uint8Array(16));
	return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

/** Active (nouvelle clé) ou désactive l'envoi ; renvoie la clé active. */
export async function setIndexNowEnabled(db: D1Like, siteId: string, enabled: boolean): Promise<string | null> {
	const key = enabled ? generateKey() : null;
	await db
		.prepare(
			`INSERT INTO site_seo (site_id, indexnow_key) VALUES (?, ?)
			 ON CONFLICT (site_id) DO UPDATE SET indexnow_key = excluded.indexnow_key`
		)
		.bind(siteId, key)
		.run();
	return key;
}

/** Adresse publique du site : son domaine s'il en a un, sinon celle de la requête. */
export function siteOrigin(site: Pick<Site, 'custom_domain'>, requestOrigin: string): string {
	const domain = site.custom_domain?.trim().replace(/^https?:\/\//, '').replace(/\/.*$/, '');
	return domain ? `https://${domain}` : requestOrigin;
}

export function isPublicHost(hostname: string): boolean {
	return !(
		hostname === 'localhost' ||
		hostname.endsWith('.localhost') ||
		hostname.endsWith('.local') ||
		/^\d+\.\d+\.\d+\.\d+$/.test(hostname) ||
		hostname.includes(':')
	);
}

/** Envoie les chemins à IndexNow ; `null` si l'envoi est désactivé ou le domaine local. */
export async function submitToIndexNow(
	db: D1Like,
	siteId: string,
	origin: string,
	paths: string[]
): Promise<number | null> {
	const { key } = await indexNowState(db, siteId);
	const host = new URL(origin).hostname;
	if (!key || !isPublicHost(host) || isProvisionalHost(host) || paths.length === 0) return null;

	const urlList = [...new Set(paths)].slice(0, MAX_URLS).map((path) => new URL(path, origin).href);
	// 0 = le moteur n'a pas répondu (réseau) : affiché tel quel dans l'onglet Indexation.
	const status = await fetch(ENDPOINT, {
		method: 'POST',
		headers: { 'Content-Type': 'application/json; charset=utf-8' },
		body: JSON.stringify({ host, key, keyLocation: `${origin}/${key}.txt`, urlList })
	}).then(
		(response) => response.status,
		() => 0
	);
	await db
		.prepare(
			`UPDATE site_seo SET indexnow_last_sent_at = ?, indexnow_last_status = ?, indexnow_last_count = ?
			 WHERE site_id = ?`
		)
		.bind(new Date().toISOString(), status, urlList.length, siteId)
		.run();
	return status;
}

/** Prévient IndexNow après la réponse (le visiteur de l'admin n'attend pas le moteur). */
export function notifyIndexNow(
	siteId: string,
	requestOrigin: string,
	paths: Array<string | null>
): void {
	const db = getServerD1();
	const kept = paths.filter((path): path is string => Boolean(path));
	if (!db || !isSiteInstance() || kept.length === 0) return;

	const task = getServerDb()
		.getSite(siteId)
		.then((site) =>
			site && !site.seo_defaults?.noindex ? submitToIndexNow(db, siteId, siteOrigin(site, requestOrigin), kept) : null
		)
		.catch(() => null);
	waitUntil(task);
}
