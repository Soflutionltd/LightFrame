<!--
  LIGHTFRAME - Statistiques : carte à onglets, un tableau par dimension.
  Les listes absentes du rapport sont chargées à la demande ; une ligne de visite ou de
  page filtre tout le rapport ; chaque liste s'exporte en CSV.
-->
<script lang="ts">
	import { page } from '$app/state';
	import { Download } from '#lib/components/icons.js';
	import type { AnalyticsDimension, AnalyticsFilterDimension, DimensionRows } from '#lib/types/analytics.js';
	import {
		DIMENSION_TITLES,
		formatDuration,
		formatNumber,
		formatPercent,
		isFilterDimension,
		rowLabel,
		toCsv
	} from './format';
	import { m } from '#lib/paraglide/messages.js';

	let {
		title,
		tabs,
		lists,
		total,
		wide = false,
		filterHref,
		description
	}: {
		title: string;
		tabs: AnalyticsDimension[];
		lists: Partial<Record<AnalyticsDimension, DimensionRows>>;
		/** Visites de la période, pour la part de chaque ligne. */
		total: number;
		wide?: boolean;
		filterHref: (dimension: AnalyticsFilterDimension, key: string) => string;
		description?: string;
	} = $props();

	const VISIBLE_ROWS = 10;

	let tab = $state<AnalyticsDimension | null>(null);
	let active = $derived(tab ?? tabs[0]);
	let expanded = $state(false);
	let fetched = $state<Record<string, DimensionRows>>({});
	let failed = $state<string | null>(null);
	let exporting = $state(false);
	let exportFailed = $state<string | null>(null);

	function dataUrl(dimension: AnalyticsDimension, all = false): string {
		const params = new URLSearchParams(page.url.search);
		params.set('dim', dimension);
		if (all) params.set('all', '1');
		return `${page.url.pathname}/data?${params}`;
	}

	let cacheKey = $derived(`${page.url.search}|${active}`);
	let list = $derived(lists[active] ?? fetched[cacheKey] ?? null);

	$effect(() => {
		if (lists[active] || fetched[cacheKey]) return;
		const key = cacheKey;
		const controller = new AbortController();
		failed = null;
		fetch(dataUrl(active), { signal: controller.signal })
			.then((response) => {
				if (!response.ok) throw new Error(`HTTP ${response.status}`);
				return response.json() as Promise<DimensionRows>;
			})
			.then((rows) => (fetched[key] = rows))
			.catch((error: unknown) => {
				if (!controller.signal.aborted) failed = error instanceof Error ? error.message : String(error);
			});
		return () => controller.abort();
	});

	function select(dimension: AnalyticsDimension) {
		tab = dimension;
		expanded = false;
	}

	let limit = $derived(expanded ? Number.POSITIVE_INFINITY : VISIBLE_ROWS);
	/** Les listes arrivent triées par leur valeur principale : la première ligne donne l'échelle. */
	let maxValue = $derived.by(() => {
		const first = list?.rows[0];
		if (!list || !first) return 1;
		if (list.kind === 'session') return Math.max(1, list.rows[0].sessions);
		if (list.kind === 'page') return Math.max(1, list.rows[0].pageviews);
		return Math.max(1, list.rows[0].events);
	});
	let hiddenCount = $derived(list && !expanded ? Math.max(0, list.rows.length - VISIBLE_ROWS) : 0);

	async function exportCsv() {
		exporting = true;
		exportFailed = null;
		try {
			const response = await fetch(dataUrl(active, true));
			if (!response.ok) throw new Error(`HTTP ${response.status}`);
			const blob = new Blob([toCsv((await response.json()) as DimensionRows)], { type: 'text/csv;charset=utf-8' });
			const link = document.createElement('a');
			link.href = URL.createObjectURL(blob);
			link.download = `lightframe-stats-${active}-${page.url.searchParams.get('period') ?? '30d'}.csv`;
			link.click();
			URL.revokeObjectURL(link.href);
		} catch (error) {
			exportFailed = error instanceof Error ? error.message : String(error);
		} finally {
			exporting = false;
		}
	}

	const share = (value: number) => (total > 0 ? formatPercent(value / total) : '');
	const rate = (part: number, whole: number) => (whole > 0 ? formatPercent(part / whole) : '');
</script>

{#snippet nameCell(dimension: AnalyticsDimension, key: string, value: number)}
	{@const { label, detail } = rowLabel(dimension, key)}
	<th scope="row" class="name-col">
		<span class="bar" style:width="{(value / maxValue) * 100}%" aria-hidden="true"></span>
		{#if isFilterDimension(dimension)}
			<a class="name" href={filterHref(dimension, key)} data-sveltekit-reset="false" title={m.stats_filter_on({ label })}>
				<span class="label">{label}</span>
				{#if detail}<span class="detail">{detail}</span>{/if}
			</a>
		{:else}
			<span class="name">
				<span class="label" title={label}>{label}</span>
				{#if detail}<span class="detail" title={detail}>{detail}</span>{/if}
			</span>
		{/if}
	</th>
{/snippet}

<section class="card" class:wide>
	<div class="card-head">
		<div>
			<h2 class="card-title">{title}</h2>
			{#if description}<p class="card-description">{description}</p>{/if}
		</div>
		<button type="button" class="export" onclick={exportCsv} disabled={exporting || !list?.rows.length} aria-label={m.stats_export_aria({ title: DIMENSION_TITLES[active]() })}>
			<Download size={14} />
			<span>CSV</span>
		</button>
	</div>

	{#if exportFailed}
		<p class="state state-error" role="alert">{m.stats_export_failed({ error: exportFailed })}</p>
	{/if}

	{#if tabs.length > 1}
		<div class="tabs" role="tablist" aria-label={title}>
			{#each tabs as dimension (dimension)}
				<button
					type="button"
					role="tab"
					class="tab"
					class:active={active === dimension}
					aria-selected={active === dimension}
					onclick={() => select(dimension)}
				>
					{DIMENSION_TITLES[dimension]()}
				</button>
			{/each}
		</div>
	{/if}

	{#if failed}
		<p class="state state-error" role="alert">{m.stats_list_failed({ error: failed })}</p>
	{:else if !list}
		<p class="state" aria-busy="true">{m.common_loading()}</p>
	{:else if list.rows.length === 0}
		<p class="state">{m.stats_nothing()}</p>
	{:else}
		<div class="scroller">
			<table>
				<thead>
					<tr>
						<th scope="col" class="name-col">{DIMENSION_TITLES[active]()}</th>
						{#if list.kind === 'session'}
							<th scope="col">{m.stats_metric_sessions()}</th>
							{#if wide}
								<th scope="col">{m.stats_metric_visitors()}</th>
								<th scope="col">{m.stats_col_bounce()}</th>
								<th scope="col">{m.stats_col_avg_duration()}</th>
								<th scope="col">{m.stats_metric_conversion_rate()}</th>
							{:else}
								<th scope="col">{m.stats_col_share()}</th>
							{/if}
						{:else if list.kind === 'page'}
							<th scope="col">{m.stats_col_views()}</th>
							<th scope="col">{m.stats_metric_visitors()}</th>
							{#if wide}
								<th scope="col">{m.stats_col_entries()}</th>
								<th scope="col">{m.stats_col_exit_rate()}</th>
								<th scope="col">{m.stats_col_avg_time()}</th>
								<th scope="col">{m.stats_col_scroll()}</th>
							{/if}
						{:else}
							<th scope="col">{m.stats_col_count()}</th>
							<th scope="col">{m.stats_metric_visitors()}</th>
							{#if wide}<th scope="col">{m.stats_metric_sessions()}</th>{/if}
						{/if}
					</tr>
				</thead>
				<tbody>
					{#if list.kind === 'session'}
						{#each list.rows.slice(0, limit) as row (row.key)}
							<tr>
								{@render nameCell(list.dimension, row.key, row.sessions)}
								<td>{formatNumber(row.sessions)}</td>
								{#if wide}
									<td>{formatNumber(row.visitors)}</td>
									<td>{rate(row.bounces, row.sessions)}</td>
									<td>{formatDuration(row.sessions > 0 ? row.engagedMs / row.sessions : 0)}</td>
									<td>{rate(row.converting, row.sessions)}</td>
								{:else}
									<td class="muted">{share(row.sessions)}</td>
								{/if}
							</tr>
						{/each}
					{:else if list.kind === 'page'}
						{#each list.rows.slice(0, limit) as row (row.key)}
							<tr>
								{@render nameCell(list.dimension, row.key, row.pageviews)}
								<td>{formatNumber(row.pageviews)}</td>
								<td>{formatNumber(row.visitors)}</td>
								{#if wide}
									<td>{formatNumber(row.entries)}</td>
									<td>{rate(row.exits, row.pageviews)}</td>
									<td>{row.avgEngagedMs === null ? '' : formatDuration(row.avgEngagedMs)}</td>
									<td>{row.avgScroll === null ? '' : formatPercent(row.avgScroll / 100)}</td>
								{/if}
							</tr>
						{/each}
					{:else}
						{#each list.rows.slice(0, limit) as row (row.key)}
							<tr>
								{@render nameCell(list.dimension, row.key, row.events)}
								<td>{formatNumber(row.events)}</td>
								<td>{formatNumber(row.visitors)}</td>
								{#if wide}<td>{formatNumber(row.sessions)}</td>{/if}
							</tr>
						{/each}
					{/if}
				</tbody>
			</table>
		</div>
		{#if hiddenCount > 0 || expanded}
			<button type="button" class="more" onclick={() => (expanded = !expanded)}>
				{expanded ? m.stats_collapse() : m.stats_show_all_rows({ count: formatNumber(list.rows.length) })}
			</button>
		{/if}
	{/if}
</section>

<style>
	.card {
		padding: 24px;
		min-width: 0;
		border-radius: 16px;
		border: 1px solid var(--color-border);
		background: var(--color-bg-primary);
	}

	.wide {
		grid-column: 1 / -1;
	}

	.card-head {
		display: flex;
		align-items: flex-start;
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

	.card-description {
		margin: 4px 0 0;
		font-size: 12.5px;
		line-height: 1.5;
		color: var(--color-text-secondary);
	}

	.export {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		flex-shrink: 0;
		padding: 6px 12px;
		border-radius: 999px;
		border: 1px solid var(--color-border);
		background: transparent;
		color: var(--color-text-secondary);
		font: 500 12px/1 ui-sans-serif, system-ui, sans-serif;
		cursor: pointer;
		transition:
			background 180ms ease,
			color 180ms ease,
			border-color 180ms ease;
	}

	.export:hover:not(:disabled) {
		border-color: var(--color-border-hover);
		background: var(--color-bg-tertiary);
		color: var(--color-text-primary);
	}

	.export:disabled {
		opacity: 0.5;
		cursor: default;
	}

	.tabs {
		display: flex;
		flex-wrap: wrap;
		gap: 4px;
		margin: -4px 0 14px;
	}

	.tab {
		padding: 6px 12px;
		border-radius: 999px;
		border: 1px solid transparent;
		background: transparent;
		color: var(--color-text-secondary);
		font: 500 12.5px/1 ui-sans-serif, system-ui, sans-serif;
		cursor: pointer;
		transition:
			background 180ms ease,
			color 180ms ease,
			border-color 180ms ease;
	}

	.tab:hover {
		background: var(--color-bg-tertiary);
		color: var(--color-text-primary);
	}

	.tab.active {
		border-color: var(--color-border-hover);
		background: var(--color-bg-tertiary);
		color: var(--color-text-primary);
	}

	.tab:focus-visible,
	.export:focus-visible,
	.more:focus-visible,
	.name:focus-visible {
		outline: 2px solid var(--color-border-focus);
		outline-offset: 2px;
	}

	.scroller {
		overflow-x: auto;
	}

	table {
		width: 100%;
		border-collapse: separate;
		border-spacing: 0 4px;
		font-size: 13px;
		font-variant-numeric: tabular-nums;
	}

	thead th {
		padding: 0 10px 4px;
		font-size: 11.5px;
		font-weight: 500;
		color: var(--color-text-muted);
		text-align: right;
		white-space: nowrap;
	}

	thead th.name-col {
		text-align: left;
	}

	tbody th,
	tbody td {
		padding: 6px 10px;
		text-align: right;
		white-space: nowrap;
		color: var(--color-text-primary);
	}

	tbody td {
		font-weight: 600;
	}

	tbody td.muted {
		font-weight: 500;
		color: var(--color-text-secondary);
	}

	tbody th.name-col {
		position: relative;
		width: 100%;
		max-width: 0;
		text-align: left;
		font-weight: 400;
	}

	.bar {
		position: absolute;
		inset: 0 auto 0 0;
		border-radius: 8px;
		background: color-mix(in srgb, var(--color-primary) 10%, transparent);
		pointer-events: none;
	}

	.name {
		position: relative;
		display: flex;
		flex-direction: column;
		min-width: 0;
		color: inherit;
		text-decoration: none;
		border-radius: 6px;
	}

	a.name:hover .label {
		text-decoration: underline;
		text-underline-offset: 3px;
	}

	.label,
	.detail {
		overflow: hidden;
		text-overflow: ellipsis;
	}

	.label {
		font-size: 13.5px;
	}

	.detail {
		font-size: 11.5px;
		color: var(--color-text-secondary);
	}

	.state {
		margin: 0;
		padding: 16px 0;
		font-size: 13.5px;
		color: var(--color-text-secondary);
	}

	.state-error {
		color: var(--color-error);
	}

	.more {
		margin-top: 8px;
		padding: 6px 10px;
		border: none;
		border-radius: 8px;
		background: transparent;
		color: var(--color-primary);
		font: 500 12.5px/1 ui-sans-serif, system-ui, sans-serif;
		cursor: pointer;
		transition:
			background 180ms ease,
			color 180ms ease;
	}

	.more:hover {
		background: color-mix(in srgb, var(--color-primary) 8%, transparent);
	}
</style>
