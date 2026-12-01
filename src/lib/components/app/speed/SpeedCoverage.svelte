<!--
  LIGHTFRAME - Vitesse : couverture des mesures réelles par navigateur. Combien de pages vues ont
  fourni chaque mesure : le CLS ne remonte que de Chrome et de ses dérivés.
-->
<script lang="ts">
	import type { SpeedVitalsCoverage } from '#lib/types/speed.js';
	import { m } from '#lib/paraglide/messages.js';
	import { getLocale } from '#lib/i18n.js';

	let { coverage }: { coverage: SpeedVitalsCoverage[] } = $props();

	const locale = getLocale();
	const integer = new Intl.NumberFormat(locale);
	const percent = new Intl.NumberFormat(locale, { style: 'percent', maximumFractionDigits: 0 });

	function share(count: number, pageviews: number): string {
		return pageviews > 0 ? percent.format(count / pageviews) : '-';
	}
</script>

{#if coverage.length > 0}
	<section class="card">
		<h2 class="card-title">{m.speed_coverage_title()}</h2>
		<p class="card-meta">{m.speed_coverage_hint()}</p>
		<div class="scroll">
			<table>
				<thead>
					<tr>
						<th scope="col">{m.speed_col_browser()}</th>
						<th scope="col" class="num">{m.speed_col_visits()}</th>
						<th scope="col" class="num">{m.vitals_lcp()}</th>
						<th scope="col" class="num">{m.vitals_inp()}</th>
						<th scope="col" class="num">{m.vitals_cls()}</th>
					</tr>
				</thead>
				<tbody>
					{#each coverage as row (row.browser)}
						<tr>
							<th scope="row">{row.browser || m.speed_browser_unknown()}</th>
							<td class="num">{integer.format(row.pageviews)}</td>
							<td class="num">{share(row.lcp, row.pageviews)}</td>
							<td class="num">{share(row.inp, row.pageviews)}</td>
							<td class="num">{share(row.cls, row.pageviews)}</td>
						</tr>
					{/each}
				</tbody>
			</table>
		</div>
	</section>
{/if}

<style>
	.card {
		padding: 24px;
		min-width: 0;
		border-radius: 16px;
		border: 1px solid var(--color-border);
		background: var(--color-bg-primary);
	}

	.card-title {
		margin: 0;
		font-size: 15px;
		font-weight: 650;
		letter-spacing: -0.01em;
		color: var(--color-text-primary);
	}

	.card-meta {
		margin: 6px 0 14px;
		max-width: 720px;
		font-size: 13px;
		line-height: 1.55;
		color: var(--color-text-secondary);
	}

	.scroll {
		overflow-x: auto;
	}

	table {
		width: 100%;
		border-collapse: collapse;
		font-size: 13px;
	}

	thead th {
		padding: 6px 12px 6px 0;
		text-align: left;
		font-size: 12px;
		font-weight: 500;
		color: var(--color-text-secondary);
		white-space: nowrap;
	}

	tbody th,
	td {
		padding: 8px 12px 8px 0;
		border-top: 1px solid var(--color-border);
		text-align: left;
		font-weight: 400;
		color: var(--color-text-primary);
	}

	.num {
		width: 110px;
		text-align: right;
		font-variant-numeric: tabular-nums;
	}

	th:last-child,
	td:last-child {
		padding-right: 0;
	}
</style>
