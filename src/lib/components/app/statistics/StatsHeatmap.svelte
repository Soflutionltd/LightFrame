<!--
  LIGHTFRAME - Statistiques : visites par jour de la semaine et heure locale du visiteur.
-->
<script lang="ts">
	import type { HeatCell } from '#lib/types/analytics.js';
	import { formatNumber } from './format';
	import { m } from '#lib/paraglide/messages.js';
	import { getLocale } from '#lib/i18n.js';

	let { cells }: { cells: HeatCell[] } = $props();

	/** Du lundi au dimanche : le 1er janvier 2024 était un lundi. */
	const locale = getLocale();
	const weekdays = (weekday: 'short' | 'long') =>
		Array.from({ length: 7 }, (_, day) =>
			new Intl.DateTimeFormat(locale, { weekday, timeZone: 'UTC' }).format(Date.UTC(2024, 0, 1 + day))
		);
	const DAYS = weekdays('short');
	const DAY_NAMES = weekdays('long');
	const HOURS = Array.from({ length: 24 }, (_, hour) => hour);

	let grid = $derived.by(() => {
		const values = Array.from({ length: 7 }, () => Array.from({ length: 24 }, () => 0));
		for (const cell of cells) {
			if (cell.weekday >= 0 && cell.weekday < 7 && cell.hour >= 0 && cell.hour < 24) values[cell.weekday][cell.hour] = cell.sessions;
		}
		return values;
	});
	let maxValue = $derived(Math.max(1, ...cells.map((cell) => cell.sessions)));
	let peak = $derived(cells.reduce<HeatCell | null>((best, cell) => (!best || cell.sessions > best.sessions ? cell : best), null));
</script>

<section class="card">
	<div class="card-head">
		<div>
			<h2 class="card-title">{m.stats_heat_title()}</h2>
			<p class="card-description">
				{m.stats_heat_local()}
				{#if peak}{m.stats_heat_peak({ day: DAY_NAMES[peak.weekday], hour: m.stats_hour({ hour: peak.hour }) })}{/if}
			</p>
		</div>
	</div>
	{#if cells.length === 0}
		<p class="state">{m.stats_nothing()}</p>
	{:else}
		<div class="scroller">
			<table class="heatmap">
				<thead>
					<tr>
						<th scope="col"><span class="visually-hidden">{m.stats_day()}</span></th>
						{#each HOURS as hour (hour)}
							<th scope="col" class="hour" aria-label={m.stats_hour({ hour })}>{hour % 3 === 0 ? m.stats_hour({ hour }) : ''}</th>
						{/each}
					</tr>
				</thead>
				<tbody>
					{#each grid as values, weekday (weekday)}
						<tr>
							<th scope="row" class="day">{DAYS[weekday]}</th>
							{#each values as sessions, hour (hour)}
								<td
									class="cell"
									style:--level={sessions / maxValue}
									title={m.stats_heat_cell({ day: DAY_NAMES[weekday], hour: m.stats_hour({ hour }), visits: m.stats_n_visits({ count: sessions, formatted: formatNumber(sessions) }) })}
								>
									<span class="visually-hidden">{formatNumber(sessions)}</span>
								</td>
							{/each}
						</tr>
					{/each}
				</tbody>
			</table>
		</div>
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

	/* Positionné : les textes réservés aux lecteurs d'écran (absolus) restent dans la zone qui défile. */
	.scroller {
		position: relative;
		overflow-x: auto;
	}

	.heatmap {
		width: 100%;
		min-width: 560px;
		border-collapse: separate;
		border-spacing: 3px;
		table-layout: fixed;
	}

	.hour {
		font-size: 10.5px;
		font-weight: 500;
		color: var(--color-text-muted);
		text-align: left;
		white-space: nowrap;
	}

	.day {
		width: 40px;
		padding-right: 6px;
		font-size: 11.5px;
		font-weight: 500;
		color: var(--color-text-secondary);
		text-align: left;
	}

	.cell {
		height: 22px;
		border-radius: 4px;
		background: color-mix(in srgb, var(--color-primary) calc(var(--level) * 85% + 4%), var(--color-bg-tertiary));
	}

	.state {
		margin: 0;
		padding: 16px 0;
		font-size: 13.5px;
		color: var(--color-text-secondary);
	}

	.visually-hidden {
		position: absolute;
		width: 1px;
		height: 1px;
		overflow: hidden;
		clip: rect(0 0 0 0);
		white-space: nowrap;
	}
</style>
