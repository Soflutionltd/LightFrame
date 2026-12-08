/**
 * LIGHTFRAME — Client du relais stateless de mise à jour (instances auto-hébergées).
 *
 * Permet aux instances sur Cloudflare Workers Free (10 ms de CPU par requête / Cron) de lancer
 * une mise à jour en un clic ou automatique avec un seul `fetch` léger (< 2 ms CPU).
 * Par défaut, pointe vers le relais officiel hébergé par Soflution (`DEFAULT_UPDATE_RELAY_URL`),
 * surchargeable vers son propre relais ou désactivable (`UPDATE_RELAY_URL=direct`).
 */

import type { CloudflareTarget, Fetcher } from './cloudflare.js';

export const DEFAULT_UPDATE_RELAY_URL = 'https://lightframe-updater.soflution.com';

/** Fenêtre d'étalement (en ms) des mises à jour automatiques après publication d'une version. */
export const AUTO_ROLLOUT_WINDOW_MS = 2 * 60 * 60 * 1000;

export interface RelayEnqueueResult {
	status: 'queued' | 'up_to_date';
	version: string;
	jobId?: string;
	jobToken?: string;
}

export interface RelayJobStatus {
	id: string;
	version: string;
	status: 'queued' | 'in_progress' | 'completed';
	conclusion: 'success' | 'failure' | null;
	detail: string | null;
}

/**
 * Résout l'URL du relais à partir de `UPDATE_RELAY_URL`.
 *  - `off`, `none`, `direct` → `null` (installation directe dans le Worker, ex. Workers Paid).
 *  - URL `https://...` → ce relais personnalisé.
 *  - absent / vide → `DEFAULT_UPDATE_RELAY_URL`.
 */
export function resolveUpdateRelayUrl(raw: unknown): string | null {
	if (typeof raw !== 'string') return DEFAULT_UPDATE_RELAY_URL;
	const trimmed = raw.trim();
	if (!trimmed) return DEFAULT_UPDATE_RELAY_URL;
	const lower = trimmed.toLowerCase();
	if (lower === 'off' || lower === 'none' || lower === 'direct' || lower === 'false') return null;
	try {
		const parsed = new URL(trimmed);
		if (parsed.protocol !== 'https:') return DEFAULT_UPDATE_RELAY_URL;
		return parsed.origin + parsed.pathname.replace(/\/+$/, '');
	} catch {
		return DEFAULT_UPDATE_RELAY_URL;
	}
}

/**
 * Délai déterministe (0 à `windowMs`) propre à chaque Worker : lisse la charge mondiale
 * lorsqu'une nouvelle version est publiée et que des milliers d'instances ont leur Cron horaire.
 */
export function rolloutDelayMs(accountId: string, workerName: string, windowMs = AUTO_ROLLOUT_WINDOW_MS): number {
	const input = `${accountId.toLowerCase()}:${workerName.toLowerCase()}`;
	let hash = 2166136261;
	for (let index = 0; index < input.length; index += 1) {
		hash ^= input.charCodeAt(index);
		hash = Math.imul(hash, 16777619);
	}
	return (hash >>> 0) % Math.max(1, windowMs);
}

/** Vrai si la fenêtre de déploiement automatique de cette instance est ouverte pour `publishedAt`. */
export function isRolloutWindowOpen(
	publishedAt: string,
	accountId: string,
	workerName: string,
	nowMs = Date.now(),
	windowMs = AUTO_ROLLOUT_WINDOW_MS
): boolean {
	const publishedMs = Date.parse(publishedAt);
	if (!Number.isFinite(publishedMs)) return true;
	return nowMs >= publishedMs + rolloutDelayMs(accountId, workerName, windowMs);
}

/** Envoie la demande de mise à jour au relais (répond 202 immédiatement). */
export async function enqueueRelayUpdate(
	relayUrl: string,
	input: {
		target: CloudflareTarget;
		installed: string;
		appliedMigrations: string[];
		origin: string | null;
	},
	fetcher: Fetcher = fetch
): Promise<RelayEnqueueResult> {
	const response = await fetcher(`${relayUrl}/update`, {
		method: 'POST',
		headers: { 'content-type': 'application/json' },
		body: JSON.stringify({
			accountId: input.target.accountId,
			workerName: input.target.workerName,
			token: input.target.token,
			installed: input.installed,
			appliedMigrations: input.appliedMigrations,
			origin: input.origin
		})
	});
	const body = (await response.json().catch(() => ({}))) as {
		status?: string;
		version?: string;
		jobId?: string;
		jobToken?: string;
		error?: string;
	};
	if (!response.ok) {
		throw new Error(body.error || `Relais de mise à jour : réponse ${response.status}.`);
	}
	if (body.status === 'up_to_date' && typeof body.version === 'string') {
		return { status: 'up_to_date', version: body.version };
	}
	if (typeof body.jobId !== 'string' || typeof body.jobToken !== 'string' || typeof body.version !== 'string') {
		throw new Error('Réponse inattendue du relais de mise à jour.');
	}
	return {
		status: 'queued',
		version: body.version,
		jobId: body.jobId,
		jobToken: body.jobToken
	};
}

/** Interroge le relais sur l'avancement d'une tâche ; retourne null si introuvable ou expirée. */
export async function fetchRelayJobStatus(
	relayUrl: string,
	jobId: string,
	jobToken: string,
	fetcher: Fetcher = fetch
): Promise<RelayJobStatus | null> {
	try {
		const response = await fetcher(`${relayUrl}/jobs/${encodeURIComponent(jobId)}`, {
			headers: { authorization: `Bearer ${jobToken}`, 'cache-control': 'no-cache' }
		});
		if (!response.ok) return null;
		const body = (await response.json()) as RelayJobStatus;
		if (!body || typeof body.status !== 'string') return null;
		return body;
	} catch {
		return null;
	}
}
