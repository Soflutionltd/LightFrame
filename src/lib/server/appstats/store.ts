/**
 * LIGHTFRAME - Statistiques d'application : écriture des événements et limite de débit (D1).
 *
 * La purge à 25 mois est faite par `compactAnalytics` (statistiques du site), au premier
 * événement de chaque journée.
 */
import type { D1Like } from '#lib/db/d1-adapter.js';
import type { AppEventType, AppPlatform } from '#lib/types/appstats.js';
import { utcDay } from '../analytics/classify';

/**
 * Événements acceptés par minute pour une même empreinte (adresse IP et client HTTP du jour).
 * Large pour un usage réel, plusieurs personnes pouvant partager une adresse sur un réseau mobile.
 */
export const APP_RATE_LIMIT = { count: 240, windowMs: 60_000 } as const;

export type AppEvent = {
	siteId: string;
	/** Empreinte anonyme du jour (`visitorHash`). */
	visitor: string;
	type: AppEventType;
	/** Écran ou événement ; null pour une ouverture. */
	name: string | null;
	label: string | null;
	platform: AppPlatform;
	appVersion: string | null;
	osVersion: string | null;
	language: string | null;
	country: string | null;
};

export async function isAppRateLimited(db: D1Like, siteId: string, visitor: string, now: Date): Promise<boolean> {
	const row = await db
		.prepare('SELECT COUNT(*) AS total FROM app_events WHERE site_id = ? AND visitor = ? AND created_at > ?')
		.bind(siteId, visitor, now.getTime() - APP_RATE_LIMIT.windowMs)
		.first<{ total: number }>();
	return Number(row?.total ?? 0) >= APP_RATE_LIMIT.count;
}

export async function recordAppEvent(db: D1Like, event: AppEvent, now: Date): Promise<void> {
	await db
		.prepare(
			`INSERT INTO app_events (
				site_id, day, created_at, visitor, type, name, label, platform, app_version, os_version, language, country
			) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
		)
		.bind(
			event.siteId,
			utcDay(now),
			now.getTime(),
			event.visitor,
			event.type,
			event.name,
			event.label,
			event.platform,
			event.appVersion,
			event.osVersion,
			event.language,
			event.country
		)
		.run();
}
