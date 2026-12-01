<!--
  LIGHTFRAME - Vitesse : Core Web Vitals mesurés chez les vrais visiteurs (75e centile,
  comme Google), et pages les plus lentes à s'afficher.
-->
<script lang="ts">
	import { VITAL_THRESHOLDS, type VitalName, type VitalPage, type VitalSummary } from '#lib/types/analytics.js';
	import { formatNumber, formatPercent, formatVital } from './format';
	import { m } from '#lib/paraglide/messages.js';

	let { summary, pages }: { summary: VitalSummary[]; pages: VitalPage[] } = $props();

	const VITALS: Record<VitalName, { label: () => string; description: () => string }> = {
		lcp: { label: m.vitals_lcp, description: m.vitals_lcp_hint },
		inp: { label: m.vitals_inp, description: m.vitals_inp_hint },
		cls: { label: m.vitals_cls, description: m.vitals_cls_hint },
		fcp: { label: m.vitals_fcp, description: m.vitals_fcp_hint },
		ttfb: { label: m.vitals_ttfb, description: m.vitals_ttfb_hint }
	};

	function rating(name: VitalName, value: number | null): 'good' | 'average' | 'poor' | null {
		if (value === null) return null;
		const [good, poor] = VITAL_THRESHOLDS[name];
		return value <= good ? 'good' : value <= poor ? 'average' : 'poor';
	}

	const RATING_LABELS = { good: m.vitals_good, average: m.vitals_average, poor: m.vitals_poor } as const;

	let measured = $derived(summary.some((vital) => vital.samples > 0));
</script>

<section class="card">
	<div class="card-head">
		<h2 class="card-title">{m.vitals_title()}</h2>
		<p class="card-description">
			{m.vitals_description()}
		</p>
	</div>

	{#if !measured}
		<p class="state">{m.vitals_none_period()}</p>
	{:else}
		<ul class="vitals">
			{#each summary as vital (vital.name)}
				{@const level = rating(vital.name, vital.p75)}
				<li class="vital">
					<p class="vital-label">{VITALS[vital.name].label()}</p>
					<p class="vital-value">
						{vital.p75 === null ? m.vitals_none() : formatVital(vital.name, vital.p75)}
						{#if level}<span class="badge badge-{level}">{RATING_LABELS[level]()}</span>{/if}
					</p>
					{#if vital.samples > 0}
						<div class="distribution" aria-label={m.vitals_distribution()}>
							<span class="segment segment-good" style:flex-grow={vital.good} title={m.stats_labelled({ label: m.vitals_good(), value: formatPercent(vital.good / vital.samples) })}></span>
							<span class="segment segment-average" style:flex-grow={vital.needsImprovement} title={m.stats_labelled({ label: m.vitals_average(), value: formatPercent(vital.needsImprovement / vital.samples) })}></span>
							<span class="segment segment-poor" style:flex-grow={vital.poor} title={m.stats_labelled({ label: m.vitals_poor(), value: formatPercent(vital.poor / vital.samples) })}></span>
						</div>
						<p class="vital-meta">
							{m.vitals_meta({ percent: formatPercent(vital.good / vital.samples), count: vital.samples, formatted: formatNumber(vital.samples) })}
						</p>
					{/if}
					<p class="vital-description">{VITALS[vital.name].description()}</p>
				</li>
			{/each}
		</ul>

		{#if pages.length}
			<h3 class="subtitle">{m.vitals_slowest()}</h3>
			<div class="scroller">
				<table>
					<thead>
						<tr>
							<th scope="col" class="name-col">{m.stats_col_page()}</th>
							<th scope="col">{m.vitals_samples()}</th>
							<th scope="col">{m.vitals_avg({ name: 'LCP' })}</th>
							<th scope="col">{m.vitals_avg({ name: 'INP' })}</th>
							<th scope="col">{m.vitals_avg({ name: 'CLS' })}</th>
						</tr>
					</thead>
					<tbody>
						{#each pages as row (row.path)}
							<tr>
								<th scope="row" class="name-col"><span class="path" title={row.path}>{row.path}</span></th>
								<td>{formatNumber(row.samples)}</td>
								{#each ['lcp', 'inp', 'cls'] as const as name (name)}
									{@const value = row[name]}
									<td class="rating-{rating(name, value) ?? 'none'}">{value === null ? '' : formatVital(name, value)}</td>
								{/each}
							</tr>
						{/each}
					</tbody>
				</table>
			</div>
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

	.card-head {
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

	.vitals {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(190px, 1fr));
		gap: 12px;
		margin: 0;
		padding: 0;
		list-style: none;
	}

	.vital {
		padding: 16px;
		border-radius: 12px;
		border: 1px solid var(--color-border);
		min-width: 0;
	}

	.vital-label {
		margin: 0 0 6px;
		font-size: 12.5px;
		font-weight: 500;
		color: var(--color-text-secondary);
	}

	.vital-value {
		display: flex;
		align-items: center;
		flex-wrap: wrap;
		gap: 8px;
		margin: 0 0 10px;
		font-size: 22px;
		font-weight: 700;
		letter-spacing: -0.02em;
		color: var(--color-text-primary);
		font-variant-numeric: tabular-nums;
	}

	.badge {
		padding: 3px 8px;
		border-radius: 999px;
		font-size: 11px;
		font-weight: 600;
		letter-spacing: 0;
	}

	.badge-good {
		background: var(--color-success-bg);
		color: var(--color-success);
	}

	.badge-average {
		background: var(--color-warning-bg);
		color: var(--color-warning);
	}

	.badge-poor {
		background: var(--color-error-bg);
		color: var(--color-error);
	}

	.distribution {
		display: flex;
		gap: 2px;
		height: 6px;
		border-radius: 999px;
		overflow: hidden;
	}

	.segment {
		flex-basis: 0;
	}

	.segment-good {
		background: var(--color-success);
	}

	.segment-average {
		background: var(--color-warning);
	}

	.segment-poor {
		background: var(--color-error);
	}

	.vital-meta,
	.vital-description {
		margin: 8px 0 0;
		font-size: 11.5px;
		line-height: 1.5;
		color: var(--color-text-secondary);
	}

	.vital-description {
		color: var(--color-text-muted);
	}

	.subtitle {
		margin: 24px 0 8px;
		font-size: 13px;
		font-weight: 600;
		color: var(--color-text-primary);
	}

	.scroller {
		overflow-x: auto;
	}

	table {
		width: 100%;
		border-collapse: collapse;
		font-size: 13px;
		font-variant-numeric: tabular-nums;
	}

	th,
	td {
		padding: 8px 10px;
		text-align: right;
		white-space: nowrap;
		border-bottom: 1px solid var(--color-border);
	}

	thead th {
		font-size: 11.5px;
		font-weight: 500;
		color: var(--color-text-muted);
	}

	.name-col {
		width: 100%;
		max-width: 0;
		text-align: left;
		font-weight: 400;
		color: var(--color-text-primary);
	}

	thead .name-col {
		color: var(--color-text-muted);
	}

	.path {
		display: block;
		overflow: hidden;
		text-overflow: ellipsis;
	}

	td {
		font-weight: 600;
		color: var(--color-text-primary);
	}

	.rating-good {
		color: var(--color-success);
	}

	.rating-average {
		color: var(--color-warning);
	}

	.rating-poor {
		color: var(--color-error);
	}

	.state {
		margin: 0;
		padding: 16px 0;
		font-size: 13.5px;
		color: var(--color-text-secondary);
	}
</style>
