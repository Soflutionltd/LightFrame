/**
 * LIGHTFRAME - Vitesse : note Performance des vrais visiteurs, par appareil, pour le site et chaque page.
 *
 * Lit le 75e centile de chaque mesure remontée par les visiteurs (`analytics_events`) sur la
 * période, puis le note avec les courbes de Lighthouse (`speed-score`). Tablette et téléphone sont
 * notés sur les courbes mobiles de Lighthouse, l'ordinateur sur ses courbes ordinateur.
 */
import type { D1Like } from '#lib/db/d1-adapter.js';
import type { AnalyticsRange } from '#lib/types/analytics.js';
import { SPEED_STRATEGIES, type SpeedFieldScores, type SpeedStrategy } from '#lib/types/speed.js';
import { fieldScore, type FieldPercentiles } from '#lib/server/speed-score.js';

const PERCENTILE_METRICS = ['fcp', 'lcp', 'cls', 'inp', 'ttfb'] as const;

type PercentileRow = { metric: (typeof PERCENTILE_METRICS)[number]; device: SpeedStrategy; path: string | null; value: number; samples: number };

/** Mesures d'un appareil, pour le site (`path` nul) ou une page. */
type Collected = { percentiles: FieldPercentiles; samples: number };

export type SiteFieldScores = {
	site: SpeedFieldScores;
	/** Par chemin de page ; une page sans aucune mesure n'y figure pas. */
	pages: Map<string, SpeedFieldScores>;
};

/**
 * Pour chaque mesure, le rang du 75e centile (rang le plus proche, comme le résumé des Core Web
 * Vitals de l'onglet Statistiques) est lu par page et pour tout le site, en une requête.
 */
function percentilesSql(): string {
	const ranked = PERCENTILE_METRICS.map(
		(metric) => `SELECT '${metric}' AS metric, device, path, ${metric} AS value,
			ROW_NUMBER() OVER (PARTITION BY device, path ORDER BY ${metric}) AS page_rank,
			COUNT(*) OVER (PARTITION BY device, path) AS page_count,
			ROW_NUMBER() OVER (PARTITION BY device ORDER BY ${metric}) AS site_rank,
			COUNT(*) OVER (PARTITION BY device) AS site_count
		FROM v WHERE ${metric} IS NOT NULL`
	).join('\nUNION ALL\n');
	// Les visites et leurs rangs ne sont lus qu'une fois, même cités plusieurs fois (lignes lues de D1).
	return `WITH v AS MATERIALIZED (
			SELECT path, CASE WHEN device IN ('mobile', 'tablet') THEN 'mobile' ELSE 'desktop' END AS device,
			       ${PERCENTILE_METRICS.join(', ')}
			FROM analytics_events
			WHERE site_id = ? AND day >= ? AND day <= ? AND type = 'pageview' AND device IS NOT NULL
			  AND (${PERCENTILE_METRICS.map((metric) => `${metric} IS NOT NULL`).join(' OR ')})
		),
		r AS MATERIALIZED (${ranked})
		SELECT metric, device, path, value, page_count AS samples FROM r WHERE page_rank = (page_count * 3 + 3) / 4
		UNION ALL
		SELECT metric, device, NULL AS path, value, site_count AS samples FROM r WHERE site_rank = (site_count * 3 + 3) / 4`;
}

function emptyCollected(): Record<SpeedStrategy, Collected> {
	return { mobile: { percentiles: {}, samples: 0 }, desktop: { percentiles: {}, samples: 0 } };
}

function scoresOf(collected: Record<SpeedStrategy, Collected>): SpeedFieldScores {
	return Object.fromEntries(
		SPEED_STRATEGIES.map((strategy) => [strategy, fieldScore(strategy, collected[strategy].percentiles, collected[strategy].samples)])
	) as SpeedFieldScores;
}

/** Regroupe les centiles lus en base par page et pour le site ; le nombre de visites est celui du LCP. */
export function fieldScoresOf(rows: PercentileRow[]): SiteFieldScores {
	const site = emptyCollected();
	const pages = new Map<string, Record<SpeedStrategy, Collected>>();
	for (const row of rows) {
		if (!SPEED_STRATEGIES.includes(row.device)) continue;
		let target = site;
		if (row.path !== null) {
			target = pages.get(row.path) ?? emptyCollected();
			pages.set(row.path, target);
		}
		const value = Number(row.value);
		if (!Number.isFinite(value)) continue;
		target[row.device].percentiles[row.metric] = value;
		if (row.metric === 'lcp') target[row.device].samples = Number(row.samples) || 0;
	}
	return { site: scoresOf(site), pages: new Map([...pages].map(([path, collected]) => [path, scoresOf(collected)])) };
}

/** Notes Performance des vrais visiteurs sur la période, pour le site et chacune de ses pages. */
export async function siteFieldScores(db: D1Like, siteId: string, range: AnalyticsRange): Promise<SiteFieldScores> {
	const { results } = await db.prepare(percentilesSql()).bind(siteId, range.from, range.to).all<PercentileRow>();
	return fieldScoresOf(results ?? []);
}

/** Notes d'une page sans aucune visite mesurée : rien à noter, sur aucun appareil. */
export function emptyFieldScores(): SpeedFieldScores {
	return scoresOf(emptyCollected());
}
