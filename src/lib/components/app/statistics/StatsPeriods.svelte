<!--
  LIGHTFRAME - Statistiques : choix de la période (raccourcis et dates libres), porté par l'adresse
  (`period`, `from`, `to`). Partagé par les statistiques du site et celles de l'application.
-->
<script lang="ts">
	import { page } from '$app/state';
	import { CalendarDays } from '#lib/components/icons.js';
	import type { AnalyticsPeriod, AnalyticsRange } from '#lib/types/analytics.js';
	import { m } from '#lib/paraglide/messages.js';

	let {
		period,
		range,
		keep = []
	}: {
		period: AnalyticsPeriod;
		/** Jours affichés, pour préremplir les dates libres ; null quand le rapport n'a pas pu être lu. */
		range: AnalyticsRange | null;
		/** Autres paramètres de l'adresse à garder quand les dates libres sont envoyées (filtres). */
		keep?: Array<[name: string, value: string]>;
	} = $props();

	const periods: Array<{ id: Exclude<AnalyticsPeriod, 'custom'>; label: string }> = [
		{ id: 'today', label: m.stats_today() },
		{ id: 'yesterday', label: m.stats_yesterday() },
		{ id: '7d', label: m.stats_n_days({ count: 7 }) },
		{ id: '30d', label: m.stats_n_days({ count: 30 }) },
		{ id: '90d', label: m.stats_n_days({ count: 90 }) },
		{ id: '12m', label: m.stats_n_months({ count: 12 }) }
	];

	function periodHref(id: string): string {
		const params = new URLSearchParams(page.url.search);
		params.set('period', id);
		params.delete('from');
		params.delete('to');
		return `?${params}`;
	}

	let customOpen = $state(false);
	let showCustom = $derived(customOpen || period === 'custom');
	/** Jour UTC, comme les bornes des périodes côté serveur. */
	const today = new Date().toISOString().slice(0, 10);
</script>

<div class="toolbar">
	<nav class="periods" aria-label={m.stats_period_label()}>
		{#each periods as option (option.id)}
			<a
				class="period"
				class:active={period === option.id}
				href={periodHref(option.id)}
				data-sveltekit-reset="false"
				data-sveltekit-replacestate
				aria-current={period === option.id ? 'page' : undefined}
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

	{#if showCustom && range}
		<form class="custom" method="GET" data-sveltekit-reset="false" data-sveltekit-replacestate>
			<input type="hidden" name="period" value="custom" />
			{#each keep as [name, value] (name)}
				<input type="hidden" {name} {value} />
			{/each}
			<label>
				<span>{m.stats_from()}</span>
				<input type="date" name="from" value={range.from} max={today} required />
			</label>
			<label>
				<span>{m.stats_to()}</span>
				<input type="date" name="to" value={range.to} max={today} required />
			</label>
			<button type="submit" class="apply">{m.stats_apply()}</button>
		</form>
	{/if}
</div>

<style>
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
	.custom input:focus-visible {
		outline: 2px solid var(--color-border-focus);
		outline-offset: 2px;
	}
</style>
