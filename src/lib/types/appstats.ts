/**
 * LIGHTFRAME - Statistiques d'application : types partagés entre serveur et admin.
 */
import type { AnalyticsGranularity, AnalyticsRange } from './analytics.js';

/**
 * Droit d'une clé d'envoi : écrire les événements d'une application mobile (`POST /api/collect/app`),
 * rien d'autre. Embarquée dans une application, une telle clé peut en être extraite : elle ne porte
 * que ce droit, pour un seul site, et aucune route de l'API v1 ne l'accepte.
 */
export const APP_EVENTS_SCOPE = 'appstats:write';

export const APP_EVENT_TYPES = ['open', 'screen', 'event'] as const;
export type AppEventType = (typeof APP_EVENT_TYPES)[number];

export const APP_PLATFORMS = ['ios', 'android'] as const;
export type AppPlatform = (typeof APP_PLATFORMS)[number];

export type AppMetrics = {
	/** Personnes actives : empreintes distinctes de chaque jour, additionnées (une personne n'est pas reconnue d'un jour à l'autre). */
	people: number;
	opens: number;
	screens: number;
	events: number;
};

/** Un point de courbe : une heure (AAAA-MM-JJTHH, UTC), un jour (AAAA-MM-JJ) ou un mois (AAAA-MM). */
export type AppPoint = AppMetrics & { label: string };

export type AppRow = { key: string; count: number; people: number };

/** Événement nommé et son libellé (vide quand l'application n'en envoie pas). */
export type AppNamedEventRow = { name: string; label: string; count: number; people: number };

export type AppVersionRow = { platform: AppPlatform; version: string; count: number; people: number };

export type AppStatsReport = {
	range: AnalyticsRange;
	previousRange: AnalyticsRange;
	granularity: AnalyticsGranularity;
	/** Faux tant que l'application n'a jamais rien envoyé pour ce site. */
	connected: boolean;
	totals: AppMetrics;
	previousTotals: AppMetrics;
	series: AppPoint[];
	previousSeries: AppPoint[];
	screens: AppRow[];
	events: AppNamedEventRow[];
	platforms: AppRow[];
	versions: AppVersionRow[];
	countries: AppRow[];
};
