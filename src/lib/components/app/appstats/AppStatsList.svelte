<!--
  LIGHTFRAME - Statistiques d'application : une liste classée (écrans, événements, plateformes,
  versions, pays), dans le style des tableaux des statistiques du site.
-->
<script lang="ts" module>
	export type AppStatsListRow = { id: string; label: string; detail?: string; value: number; secondary: number };
</script>

<script lang="ts">
	import { formatNumber, formatPercent } from '#lib/components/app/statistics/format.js';
	import { m } from '#lib/paraglide/messages.js';

	let {
		title,
		nameTitle,
		valueTitle,
		secondaryTitle,
		rows,
		shareOf = null,
		wide = false
	}: {
		title: string;
		nameTitle: string;
		valueTitle: string;
		secondaryTitle: string;
		/** Lignes déjà classées : la première donne l'échelle des barres. */
		rows: AppStatsListRow[];
		/** Total dont la seconde colonne montre la part de chaque ligne ; null pour y afficher `secondary`. */
		shareOf?: number | null;
		wide?: boolean;
	} = $props();

	const VISIBLE_ROWS = 10;

	let expanded = $state(false);
	let shown = $derived(expanded ? rows : rows.slice(0, VISIBLE_ROWS));
	let maxValue = $derived(Math.max(1, rows[0]?.value ?? 0));
</script>

<section class="card" class:wide>
	<h2 class="card-title">{title}</h2>

	{#if rows.length === 0}
		<p class="state">{m.stats_nothing()}</p>
	{:else}
		<div class="scroller">
			<table>
				<thead>
					<tr>
						<th scope="col" class="name-col">{nameTitle}</th>
						<th scope="col">{valueTitle}</th>
						<th scope="col">{secondaryTitle}</th>
					</tr>
				</thead>
				<tbody>
					{#each shown as row (row.id)}
						<tr>
							<th scope="row" class="name-col">
								<span class="bar" style:width="{(row.value / maxValue) * 100}%" aria-hidden="true"></span>
								<span class="name">
									<span class="label" title={row.label}>{row.label}</span>
									{#if row.detail}<span class="detail" title={row.detail}>{row.detail}</span>{/if}
								</span>
							</th>
							<td>{formatNumber(row.value)}</td>
							<td class="muted">
								{#if shareOf === null}
									{formatNumber(row.secondary)}
								{:else if shareOf > 0}
									{formatPercent(row.value / shareOf)}
								{/if}
							</td>
						</tr>
					{/each}
				</tbody>
			</table>
		</div>
		{#if rows.length > VISIBLE_ROWS}
			<button type="button" class="more" aria-expanded={expanded} onclick={() => (expanded = !expanded)}>
				{expanded ? m.stats_collapse() : m.stats_show_all_rows({ count: formatNumber(rows.length) })}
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

	.card-title {
		margin: 0 0 16px;
		font-size: 15px;
		font-weight: 650;
		letter-spacing: -0.01em;
		color: var(--color-text-primary);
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

	.more {
		margin-top: 8px;
		padding: 6px 10px;
		border: none;
		border-radius: 8px;
		background: transparent;
		color: var(--color-primary);
		font: 500 12.5px/1 ui-sans-serif, system-ui, sans-serif;
		cursor: pointer;
		transition: background 180ms ease;
	}

	.more:hover {
		background: color-mix(in srgb, var(--color-primary) 8%, transparent);
	}

	.more:focus-visible {
		outline: 2px solid var(--color-border-focus);
		outline-offset: 2px;
	}
</style>
