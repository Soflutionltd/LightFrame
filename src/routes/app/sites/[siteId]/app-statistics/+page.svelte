<!--
  LIGHTFRAME - Statistiques d'application (extension `appstats`) : usage de l'application mobile
  du site. Personnes actives, ouvertures, écrans vus, événements, puis les classements. Tant
  qu'aucun événement n'est arrivé, la page explique comment brancher l'application.
-->
<script lang="ts">
	import { page } from '$app/state';
	import { AppTopbar } from '#lib/components/app/index.js';
	import AppStatsList, { type AppStatsListRow } from '#lib/components/app/appstats/AppStatsList.svelte';
	import StatsChart from '#lib/components/app/statistics/StatsChart.svelte';
	import StatsPeriods from '#lib/components/app/statistics/StatsPeriods.svelte';
	import { formatNumber, formatPercent, rangeLabel, rowLabel } from '#lib/components/app/statistics/format.js';
	import { ArrowDown, ArrowUp, BarChart3, KeyRound, Smartphone } from '#lib/components/icons.js';
	import type { AppMetrics, AppPlatform } from '#lib/types/appstats.js';
	import { m } from '#lib/paraglide/messages.js';
	import type { PageData } from './$types';

	let { data }: { data: PageData } = $props();

	let siteId = $derived(page.params.siteId ?? '');
	let report = $derived(data.report);

	type MetricId = keyof AppMetrics;
	type Metric = { id: MetricId; label: () => string; hint: () => string; value: (metrics: AppMetrics) => number; format: (value: number) => string };

	const metrics: Metric[] = [
		{ id: 'people', label: m.appstats_metric_people, hint: m.appstats_metric_people_hint, value: (totals) => totals.people, format: formatNumber },
		{ id: 'opens', label: m.appstats_metric_opens, hint: m.appstats_metric_opens_hint, value: (totals) => totals.opens, format: formatNumber },
		{ id: 'screens', label: m.appstats_metric_screens, hint: m.appstats_metric_screens_hint, value: (totals) => totals.screens, format: formatNumber },
		{ id: 'events', label: m.appstats_metric_events, hint: m.appstats_metric_events_hint, value: (totals) => totals.events, format: formatNumber }
	];

	let chartMetricId = $state<MetricId>('people');
	let chartMetric = $derived(metrics.find((metric) => metric.id === chartMetricId) ?? metrics[0]);

	/** Écart avec la période précédente ; null quand elle est vide (rien à comparer). */
	function change(now: number, before: number): { text: string; direction: 'up' | 'down' | 'flat' } | null {
		if (before === 0) return null;
		const ratio = (now - before) / before;
		const direction = Math.abs(ratio) < 0.005 ? 'flat' : ratio > 0 ? 'up' : 'down';
		return { text: `${ratio > 0 ? '+' : ''}${formatPercent(ratio)}`, direction };
	}

	/** `ios` couvre l'iPhone et l'iPad. */
	const PLATFORM_LABELS: Record<AppPlatform, string> = { ios: 'iPhone, iPad', android: 'Android' };
	const platformLabel = (key: string) => (key === 'ios' || key === 'android' ? PLATFORM_LABELS[key] : key);

	let isEmpty = $derived(report !== null && report.totals.opens + report.totals.screens + report.totals.events === 0);

	let screenRows: AppStatsListRow[] = $derived(
		(report?.screens ?? []).map((row) => ({ id: row.key, label: row.key, value: row.count, secondary: row.people }))
	);
	let eventRows: AppStatsListRow[] = $derived(
		(report?.events ?? []).map((row) => ({
			id: `${row.name}|${row.label}`,
			label: row.name,
			detail: row.label || undefined,
			value: row.count,
			secondary: row.people
		}))
	);
	let platformRows: AppStatsListRow[] = $derived(
		(report?.platforms ?? []).map((row) => ({ id: row.key, label: platformLabel(row.key), value: row.people, secondary: row.count }))
	);
	let versionRows: AppStatsListRow[] = $derived(
		(report?.versions ?? []).map((row) => ({
			id: `${row.platform}|${row.version}`,
			label: row.version,
			detail: PLATFORM_LABELS[row.platform],
			value: row.people,
			secondary: row.count
		}))
	);
	let countryRows: AppStatsListRow[] = $derived(
		(report?.countries ?? []).map((row) => ({ id: row.key, label: rowLabel('country', row.key).label, value: row.people, secondary: row.count }))
	);

	let example = $derived(
		[
			`curl -i -X POST "${data.collectUrl}" \\`,
			'  -H "Authorization: Bearer lf_xxxxxxxxxxxxxxxx" \\',
			'  -H "Content-Type: application/json" \\',
			`  -d '{"type":"screen","name":"accueil","platform":"ios","app_version":"1.0.0"}'`
		].join('\n')
	);
</script>

<svelte:head>
	<title>{m.ext_appstats_name()} — Lightframe</title>
</svelte:head>

<AppTopbar
	title={m.ext_appstats_name()}
	description={m.appstats_description()}
	{siteId}
	siteSlug={data.siteSlug}
	monoSite={data.monoSite}
/>

<div class="wrap">
	{#if !report}
		<p class="notice" role="status">{m.stats_no_db()}</p>
	{:else if !report.connected}
		<section class="setup" aria-labelledby="setup-title">
			<span class="setup-icon" aria-hidden="true"><Smartphone size={26} /></span>
			<h2 id="setup-title" class="setup-title">{m.appstats_setup_title()}</h2>
			<p class="setup-intro">{m.appstats_setup_intro()}</p>

			<ol class="steps">
				<li class="step">
					<h3 class="step-title">{m.appstats_setup_key_title()}</h3>
					<p class="step-text">{m.appstats_setup_key_text()}</p>
					<a class="step-link" href="/app/settings"><KeyRound size={15} /> {m.appstats_setup_key_link()}</a>
				</li>
				<li class="step">
					<h3 class="step-title">{m.appstats_setup_endpoint_title()}</h3>
					<p class="step-text">{m.appstats_setup_endpoint_text({ open: 'open', screen: 'screen', event: 'event' })}</p>
					<pre class="code" aria-label={m.appstats_setup_endpoint_label()}><code>POST {data.collectUrl}</code></pre>
				</li>
				<li class="step">
					<h3 class="step-title">{m.appstats_setup_example_title()}</h3>
					<p class="step-text">{m.appstats_setup_example_text()}</p>
					<pre class="code" aria-label={m.appstats_setup_example_label()}><code>{example}</code></pre>
				</li>
			</ol>

			<p class="privacy">{m.appstats_privacy()}</p>
		</section>
	{:else}
		<StatsPeriods period={data.period} range={report.range} />

		<p class="range">
			{m.stats_range({ current: rangeLabel(report.range), previous: rangeLabel(report.previousRange) })}
		</p>

		<section class="kpis" aria-label={m.stats_kpis()}>
			{#each metrics as metric (metric.id)}
				{@const delta = change(metric.value(report.totals), metric.value(report.previousTotals))}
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
						<span class="delta" class:good={delta.direction === 'up'} class:bad={delta.direction === 'down'}>
							{#if delta.direction === 'up'}<ArrowUp size={12} />{:else if delta.direction === 'down'}<ArrowDown size={12} />{/if}
							{delta.text}
						</span>
					{:else}
						<span class="delta">{m.stats_no_comparison()}</span>
					{/if}
				</button>
			{/each}
		</section>

		<section class="card chart-card" aria-label={m.stats_trend()}>
			<div class="chart-head">
				<h2 class="card-title">{chartMetric.label()}</h2>
				<div class="legend" aria-hidden="true">
					<span class="legend-item"><span class="swatch swatch-current"></span>{m.stats_legend_period()}</span>
					<span class="legend-item"><span class="swatch swatch-previous"></span>{m.stats_legend_previous()}</span>
				</div>
			</div>
			<StatsChart
				series={report.series}
				previousSeries={report.previousSeries}
				metric={chartMetric}
				detail={(point) => m.appstats_point_detail({ opens: formatNumber(point.opens), screens: formatNumber(point.screens) })}
			/>
		</section>

		{#if isEmpty}
			<div class="empty">
				<BarChart3 size={26} />
				<p class="empty-title">{m.appstats_empty_title()}</p>
				<p class="empty-text">{m.appstats_empty_text()}</p>
			</div>
		{:else}
			<div class="grid">
				<AppStatsList
					title={m.appstats_list_screens()}
					nameTitle={m.appstats_col_screen()}
					valueTitle={m.stats_col_views()}
					secondaryTitle={m.appstats_col_people()}
					rows={screenRows}
				/>
				<AppStatsList
					title={m.appstats_list_events()}
					nameTitle={m.appstats_col_event()}
					valueTitle={m.stats_col_count()}
					secondaryTitle={m.appstats_col_people()}
					rows={eventRows}
				/>
				<AppStatsList
					title={m.appstats_list_platforms()}
					nameTitle={m.appstats_col_platform()}
					valueTitle={m.appstats_col_people()}
					secondaryTitle={m.stats_col_share()}
					rows={platformRows}
					shareOf={report.totals.people}
				/>
				<AppStatsList
					title={m.appstats_list_versions()}
					nameTitle={m.appstats_col_version()}
					valueTitle={m.appstats_col_people()}
					secondaryTitle={m.stats_col_share()}
					rows={versionRows}
					shareOf={report.totals.people}
				/>
				<AppStatsList
					title={m.stats_dim_country()}
					nameTitle={m.stats_dim_country()}
					valueTitle={m.appstats_col_people()}
					secondaryTitle={m.stats_col_share()}
					rows={countryRows}
					shareOf={report.totals.people}
					wide
				/>
			</div>
		{/if}

		<p class="privacy">{m.appstats_privacy()}</p>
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

	.range {
		margin: 0 0 16px;
		font-size: 13px;
		color: var(--color-text-secondary);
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

	.kpi:focus-visible,
	.step-link:focus-visible {
		outline: 2px solid var(--color-border-focus);
		outline-offset: 2px;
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

	.card,
	.empty,
	.setup {
		border-radius: 16px;
		border: 1px solid var(--color-border);
		background: var(--color-bg-primary);
	}

	.card {
		padding: 24px;
		min-width: 0;
	}

	.chart-card {
		margin-bottom: 16px;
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

	.setup {
		max-width: 760px;
		padding: 32px;
	}

	.setup-icon {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		width: 48px;
		height: 48px;
		border-radius: var(--radius-xl);
		background: var(--color-bg-tertiary);
		color: var(--color-text-primary);
	}

	.setup-title {
		margin: 16px 0 6px;
		font-size: 18px;
		font-weight: 650;
		letter-spacing: -0.01em;
		color: var(--color-text-primary);
	}

	.setup-intro {
		margin: 0;
		max-width: 60ch;
		font-size: 14px;
		line-height: 1.6;
		color: var(--color-text-secondary);
	}

	.steps {
		display: grid;
		gap: 24px;
		margin: 24px 0 0;
		padding: 0;
		list-style: none;
		counter-reset: step;
	}

	.step {
		position: relative;
		min-width: 0;
		padding-left: 44px;
		counter-increment: step;
	}

	.step::before {
		content: counter(step);
		position: absolute;
		top: 0;
		left: 0;
		display: flex;
		align-items: center;
		justify-content: center;
		width: 28px;
		height: 28px;
		border-radius: 999px;
		background: var(--color-text-primary);
		color: var(--color-bg-primary);
		font-size: 13px;
		font-weight: 600;
		font-variant-numeric: tabular-nums;
	}

	.step-title {
		margin: 3px 0 6px;
		font-size: 15px;
		font-weight: 600;
		color: var(--color-text-primary);
	}

	.step-text {
		margin: 0;
		max-width: 64ch;
		font-size: 13.5px;
		line-height: 1.6;
		color: var(--color-text-secondary);
	}

	.step-link {
		display: inline-flex;
		align-items: center;
		gap: 8px;
		min-height: 44px;
		margin-top: 10px;
		padding: 0 16px;
		border: 1px solid var(--color-border);
		border-radius: var(--radius-md);
		background: var(--color-bg-primary);
		font-size: 14px;
		font-weight: 600;
		color: var(--color-text-primary);
		text-decoration: none;
	}

	.step-link:hover {
		border-color: var(--color-text-muted);
	}

	.code {
		margin: 10px 0 0;
		padding: 14px 16px;
		overflow-x: auto;
		border-radius: 12px;
		border: 1px solid var(--color-border);
		background: var(--color-bg-secondary);
		font: 400 12.5px/1.7 ui-monospace, SFMono-Regular, Menlo, monospace;
		color: var(--color-text-primary);
	}

	.privacy {
		margin: 24px 0 0;
		max-width: 720px;
		font-size: 12.5px;
		line-height: 1.6;
		color: var(--color-text-secondary);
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

		.setup {
			padding: 24px 20px;
		}
	}
</style>
