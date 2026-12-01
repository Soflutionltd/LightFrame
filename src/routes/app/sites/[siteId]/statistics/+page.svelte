<!--
  LIGHTFRAME - Statistiques de fréquentation du site publié.
  Mesure sans cookie : visites, acquisition, lieux, appareils, comportement, conversions,
  heures de visite, avec filtres, comparaison et export CSV.
-->
<script lang="ts">
	import { page } from '$app/state';
	import { AppTopbar } from '#lib/components/app/index.js';
	import StatsChart from '#lib/components/app/statistics/StatsChart.svelte';
	import StatsHeatmap from '#lib/components/app/statistics/StatsHeatmap.svelte';
	import StatsRealtime from '#lib/components/app/statistics/StatsRealtime.svelte';
	import StatsTable from '#lib/components/app/statistics/StatsTable.svelte';
	import {
		FILTER_TITLES,
		METRICS,
		deltaOf,
		rangeLabel,
		rowLabel,
		type MetricId
	} from '#lib/components/app/statistics/format.js';
	import { ArrowDown, ArrowUp, BarChart3, CalendarDays, X } from '#lib/components/icons.js';
	import type { AnalyticsFilterDimension, AnalyticsPeriod } from '#lib/types/analytics.js';
	import { m } from '#lib/paraglide/messages.js';
	import type { PageData } from './$types';

	let { data }: { data: PageData } = $props();

	let siteId = $derived(page.params.siteId ?? '');
	let report = $derived(data.report);

	const periods: Array<{ id: Exclude<AnalyticsPeriod, 'custom'>; label: string }> = [
		{ id: 'today', label: m.stats_today() },
		{ id: 'yesterday', label: m.stats_yesterday() },
		{ id: '7d', label: m.stats_n_days({ count: 7 }) },
		{ id: '30d', label: m.stats_n_days({ count: 30 }) },
		{ id: '90d', label: m.stats_n_days({ count: 90 }) },
		{ id: '12m', label: m.stats_n_months({ count: 12 }) }
	];

	function hrefWith(changes: Record<string, string | null>): string {
		const params = new URLSearchParams(page.url.search);
		for (const [name, value] of Object.entries(changes)) {
			if (value === null) params.delete(name);
			else params.set(name, value);
		}
		const query = params.toString();
		return query ? `?${query}` : page.url.pathname;
	}

	const filterHref = (dimension: AnalyticsFilterDimension, key: string) => hrefWith({ [`f_${dimension}`]: key });

	let filters = $derived(
		Object.entries(report?.filters ?? {}) as Array<[AnalyticsFilterDimension, string]>
	);

	let customOpen = $state(false);
	let showCustom = $derived(customOpen || data.period === 'custom');
	/** Jour UTC, comme les bornes des périodes côté serveur. */
	const today = new Date().toISOString().slice(0, 10);

	let chartMetricId = $state<MetricId>('visitors');
	let chartMetric = $derived(METRICS.find((metric) => metric.id === chartMetricId) ?? METRICS[0]);

	let isEmpty = $derived(report !== null && report.totals.sessions === 0 && report.totals.pageviews === 0);
	let total = $derived(report?.totals.sessions ?? 0);
</script>

<svelte:head>
	<title>{m.nav_statistics()} — Lightframe</title>
</svelte:head>

<AppTopbar
	title={m.nav_statistics()}
	description={m.stats_description()}
	{siteId}
	siteSlug={data.siteSlug}
	monoSite={data.monoSite}
/>

<div class="wrap">
	<div class="toolbar">
		<nav class="periods" aria-label={m.stats_period_label()}>
			{#each periods as option (option.id)}
				<a
					class="period"
					class:active={data.period === option.id}
					href={hrefWith({ period: option.id, from: null, to: null })}
					data-sveltekit-reset="false"
					data-sveltekit-replacestate
					aria-current={data.period === option.id ? 'page' : undefined}
				>
					{option.label}
				</a>
			{/each}
			<button
				type="button"
				class="period"
				class:active={showCustom}
				aria-expanded={showCustom}
				onclick={() => (customOpen = !customOpen)}
			>
				<CalendarDays size={14} />
				{m.stats_dates()}
			</button>
		</nav>

		{#if showCustom && report}
			<form class="custom" method="GET" data-sveltekit-reset="false" data-sveltekit-replacestate>
				<input type="hidden" name="period" value="custom" />
				{#each filters as [dimension, value] (dimension)}
					<input type="hidden" name="f_{dimension}" {value} />
				{/each}
				<label>
					<span>{m.stats_from()}</span>
					<input type="date" name="from" value={report.range.from} max={today} required />
				</label>
				<label>
					<span>{m.stats_to()}</span>
					<input type="date" name="to" value={report.range.to} max={today} required />
				</label>
				<button type="submit" class="apply">{m.stats_apply()}</button>
			</form>
		{/if}
	</div>

	{#if !report}
		<p class="notice" role="status">
			{m.stats_no_db()}
		</p>
	{:else}
		<p class="range">
			{m.stats_range({ current: rangeLabel(report.range), previous: rangeLabel(report.previousRange) })}
		</p>

		{#if filters.length}
			<ul class="filters" aria-label={m.stats_active_filters()}>
				{#each filters as [dimension, value] (dimension)}
					<li>
						<a class="chip" href={hrefWith({ [`f_${dimension}`]: null })} data-sveltekit-reset="false" aria-label={m.stats_remove_filter({ name: FILTER_TITLES[dimension]() })}>
							<span class="chip-name">{FILTER_TITLES[dimension]()}</span>
							<span class="chip-value">{rowLabel(dimension, value).label}</span>
							<X size={13} />
						</a>
					</li>
				{/each}
				{#if filters.length > 1}
					<li>
						<a
							class="clear"
							href={hrefWith(Object.fromEntries(filters.map(([dimension]) => [`f_${dimension}`, null])))}
							data-sveltekit-reset="false"
						>
							{m.stats_remove_all()}
						</a>
					</li>
				{/if}
			</ul>
		{/if}

		{#if report.partial}
			<p class="notice notice-info" role="status">
				{m.stats_partial()}
			</p>
		{/if}

		<section class="kpis" aria-label={m.stats_kpis()}>
			{#each METRICS as metric (metric.id)}
				{@const delta = deltaOf(metric, report.totals, report.previousTotals)}
				<button
					type="button"
					class="kpi"
					class:selected={chartMetricId === metric.id}
					class:lf-puff={chartMetricId === metric.id}
					class:lf-puff-orange={chartMetricId === metric.id}
					aria-pressed={chartMetricId === metric.id}
					title={metric.hint()}
					onclick={() => (chartMetricId = metric.id)}
				>
					<span class="kpi-label">{metric.label()}</span>
					<span class="kpi-value">{metric.format(metric.value(report.totals))}</span>
					{#if delta}
						<span
							class="delta"
							class:good={delta.good === true}
							class:bad={delta.good === false}
						>
							{#if delta.direction === 'up'}<ArrowUp size={12} />{:else if delta.direction === 'down'}<ArrowDown size={12} />{/if}
							{delta.text}
						</span>
					{:else}
						<span class="delta">{m.stats_no_comparison()}</span>
					{/if}
				</button>
			{/each}
		</section>

		<div class="top">
			<section class="card chart-card" aria-label={m.stats_trend()}>
				<div class="chart-head">
					<h2 class="card-title">{chartMetric.label()}</h2>
					<div class="legend" aria-hidden="true">
						<span class="legend-item"><span class="swatch swatch-current"></span>{m.stats_legend_period()}</span>
						<span class="legend-item"><span class="swatch swatch-previous"></span>{m.stats_legend_previous()}</span>
					</div>
				</div>
				<StatsChart series={report.series} previousSeries={report.previousSeries} metric={chartMetric} />
			</section>
			<StatsRealtime endpoint="{page.url.pathname}/realtime" />
		</div>

		{#if isEmpty}
			<div class="empty">
				<BarChart3 size={26} />
				<p class="empty-title">{m.stats_empty_title()}</p>
				<p class="empty-text">
					{m.stats_empty_text()}
				</p>
			</div>
		{:else}
			<div class="grid">
				<StatsTable
					title={m.stats_table_pages()}
					description={m.stats_table_pages_hint()}
					tabs={['page', 'landing']}
					lists={report.lists}
					{total}
					{filterHref}
					wide
				/>
				<StatsTable
					title={m.stats_table_acquisition()}
					description={m.stats_table_acquisition_hint()}
					tabs={['channel', 'source', 'referrer', 'campaign', 'medium', 'term', 'content', 'network']}
					lists={report.lists}
					{total}
					{filterHref}
					wide
				/>
				<StatsTable
					title={m.stats_table_places()}
					tabs={['country', 'region', 'city', 'language']}
					lists={report.lists}
					{total}
					{filterHref}
				/>
				<StatsTable
					title={m.stats_table_devices()}
					description={m.stats_table_devices_hint()}
					tabs={['device', 'brand', 'model', 'browser', 'browser_version', 'os', 'os_version', 'screen']}
					lists={report.lists}
					{total}
					{filterHref}
				/>
				<StatsTable
					title={m.stats_table_behaviour()}
					description={m.stats_table_behaviour_hint()}
					tabs={['click', 'contact', 'outbound', 'download', 'form', 'block']}
					lists={report.lists}
					{total}
					{filterHref}
				/>
				<StatsTable
					title={m.stats_dim_goal()}
					description={m.stats_table_conversions_hint()}
					tabs={['goal']}
					lists={report.lists}
					{total}
					{filterHref}
				/>
				<div class="wide-block"><StatsHeatmap cells={report.heatmap} /></div>
			</div>
		{/if}

		<p class="privacy">
			{m.stats_privacy()}
		</p>
	{/if}
</div>

<style>
	.wrap {
		padding: 32px 24px 64px;
		/* Pleine largeur, alignée sur la barre du haut ; plafonnée et centrée sur les très grands écrans. */
		width: 100%;
		max-width: 1680px;
		margin: 0 auto;
	}

	.toolbar {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 12px;
		margin-bottom: 16px;
	}

	.periods {
		display: inline-flex;
		flex-wrap: wrap;
		gap: 4px;
		padding: 4px;
		border-radius: 999px;
		border: 1px solid var(--color-border);
		background: var(--color-bg-primary);
	}

	.period {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		padding: 8px 16px;
		border: none;
		border-radius: 999px;
		background: transparent;
		color: var(--color-text-secondary);
		font: 500 13px/1 ui-sans-serif, system-ui, sans-serif;
		text-decoration: none;
		cursor: pointer;
		transition:
			background 180ms ease,
			color 180ms ease;
	}

	.period:hover {
		background: var(--color-bg-tertiary);
		color: var(--color-text-primary);
	}

	.period.active {
		background: var(--color-text-primary);
		color: var(--color-bg-primary);
	}

	.custom {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 8px;
	}

	.custom label {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		font-size: 13px;
		color: var(--color-text-secondary);
	}

	.custom input {
		padding: 7px 10px;
		border-radius: 10px;
		border: 1px solid var(--color-border);
		background: var(--color-bg-primary);
		color: var(--color-text-primary);
		font: 500 13px/1.2 ui-sans-serif, system-ui, sans-serif;
	}

	.apply {
		padding: 8px 16px;
		border: none;
		border-radius: 999px;
		background: var(--color-primary);
		color: var(--color-bg-primary);
		font: 600 13px/1 ui-sans-serif, system-ui, sans-serif;
		cursor: pointer;
		transition:
			opacity 180ms ease,
			transform 180ms ease;
	}

	.apply:hover {
		opacity: 0.9;
	}

	.period:focus-visible,
	.apply:focus-visible,
	.custom input:focus-visible,
	.chip:focus-visible,
	.clear:focus-visible,
	.kpi:focus-visible {
		outline: 2px solid var(--color-border-focus);
		outline-offset: 2px;
	}

	.range {
		margin: 0 0 16px;
		font-size: 13px;
		color: var(--color-text-secondary);
	}

	.filters {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 8px;
		margin: 0 0 16px;
		padding: 0;
		list-style: none;
	}

	.chip {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		max-width: 360px;
		padding: 6px 10px 6px 12px;
		border-radius: 999px;
		border: 1px solid color-mix(in srgb, var(--color-primary) 35%, transparent);
		background: color-mix(in srgb, var(--color-primary) 8%, transparent);
		color: var(--color-text-primary);
		font-size: 12.5px;
		text-decoration: none;
		transition:
			background 180ms ease,
			border-color 180ms ease;
	}

	.chip:hover {
		background: color-mix(in srgb, var(--color-primary) 14%, transparent);
	}

	.chip-name {
		color: var(--color-text-secondary);
	}

	.chip-value {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		font-weight: 600;
	}

	.clear {
		font-size: 12.5px;
		color: var(--color-text-secondary);
	}

	.notice {
		margin: 0 0 16px;
		padding: 14px 18px;
		border-radius: 12px;
		border: 1px solid rgba(180, 35, 24, 0.25);
		background: rgba(180, 35, 24, 0.06);
		color: var(--color-error);
		font-size: 14px;
		line-height: 1.6;
	}

	.notice-info {
		border-color: var(--color-border);
		background: var(--color-info-bg);
		color: var(--color-text-primary);
		font-size: 13px;
	}

	.kpis {
		display: grid;
		grid-template-columns: repeat(4, minmax(0, 1fr));
		gap: 12px;
		margin-bottom: 16px;
	}

	.kpi {
		display: flex;
		flex-direction: column;
		align-items: flex-start;
		gap: 6px;
		min-width: 0;
		padding: 18px 20px;
		border-radius: var(--radius-xl);
		border: 1px solid var(--glass-border);
		background: var(--glass-bg);
		box-shadow: inset 0 1px 0 var(--glass-highlight);
		text-align: left;
		cursor: pointer;
		transition:
			background 180ms ease,
			transform 0.3s var(--ease-out);
	}

	.kpi:hover {
		background: var(--glass-bg-hover);
	}

	.kpi:active {
		transform: scale(0.98);
	}

	.kpi.selected {
		border-color: transparent;
		background: var(--puff-bg);
		box-shadow:
			inset 0 1px 0 rgba(255, 255, 255, 0.65),
			0 18px 36px -16px var(--puff-glow);
	}

	.kpi.selected .kpi-label,
	.kpi.selected .kpi-value {
		color: inherit;
	}

	.kpi-label {
		font-size: 12.5px;
		font-weight: 500;
		color: var(--color-text-secondary);
	}

	.kpi-value {
		font-size: clamp(20px, 1.9vw, 26px);
		white-space: nowrap;
		font-weight: 700;
		letter-spacing: -0.02em;
		line-height: 1.1;
		color: var(--color-text-primary);
		font-variant-numeric: tabular-nums;
	}

	.delta {
		display: inline-flex;
		align-items: center;
		gap: 3px;
		font-size: 12px;
		font-weight: 500;
		color: var(--color-text-muted);
		font-variant-numeric: tabular-nums;
	}

	.delta.good {
		color: var(--color-success);
	}

	.delta.bad {
		color: var(--color-error);
	}

	.kpi.selected .delta {
		padding: 2px 8px;
		border-radius: var(--radius-full);
		background: rgba(255, 255, 255, 0.72);
	}

	.top {
		display: grid;
		grid-template-columns: minmax(0, 2fr) minmax(0, 1fr);
		gap: 16px;
		margin-bottom: 16px;
	}

	.card,
	.empty {
		border-radius: 16px;
		border: 1px solid var(--color-border);
		background: var(--color-bg-primary);
	}

	.card {
		padding: 24px;
		min-width: 0;
	}

	.chart-head {
		display: flex;
		flex-wrap: wrap;
		align-items: baseline;
		justify-content: space-between;
		gap: 16px;
		margin-bottom: 16px;
	}

	.card-title {
		margin: 0;
		font-size: 15px;
		font-weight: 650;
		letter-spacing: -0.01em;
		color: var(--color-text-primary);
	}

	.legend {
		display: flex;
		gap: 16px;
		font-size: 12.5px;
		color: var(--color-text-secondary);
	}

	.legend-item {
		display: inline-flex;
		align-items: center;
		gap: 6px;
	}

	.swatch {
		display: inline-block;
		width: 10px;
		height: 10px;
		border-radius: 3px;
	}

	.swatch-current {
		background: var(--color-primary);
	}

	.swatch-previous {
		background: var(--color-text-muted);
	}

	.grid {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: 16px;
	}

	.wide-block {
		grid-column: 1 / -1;
		min-width: 0;
	}

	.empty {
		display: flex;
		flex-direction: column;
		align-items: center;
		padding: 56px 24px;
		color: var(--color-text-muted);
		text-align: center;
	}

	.empty-title {
		margin: 12px 0 6px;
		font-size: 15px;
		font-weight: 600;
		color: var(--color-text-primary);
	}

	.empty-text {
		margin: 0;
		max-width: 460px;
		font-size: 13.5px;
		line-height: 1.6;
		color: var(--color-text-secondary);
	}

	.privacy {
		margin: 24px 0 0;
		max-width: 720px;
		font-size: 12.5px;
		line-height: 1.6;
		color: var(--color-text-secondary);
	}

	@media (max-width: 1024px) {
		.top {
			grid-template-columns: minmax(0, 1fr);
		}
	}

	@media (max-width: 768px) {
		.wrap {
			padding: 24px 16px 48px;
		}

		.kpis {
			grid-template-columns: repeat(2, minmax(0, 1fr));
		}

		.grid {
			grid-template-columns: minmax(0, 1fr);
		}
	}
</style>
