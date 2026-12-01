<!--
  LIGHTFRAME - Statistiques : visiteurs en ce moment, rafraîchi toutes les 15 secondes
  tant que l'onglet est visible.
-->
<script lang="ts">
	import type { RealtimeReport } from '#lib/types/analytics.js';
	import { formatNumber, rowLabel } from './format';
	import { m } from '#lib/paraglide/messages.js';

	let { endpoint }: { endpoint: string } = $props();

	const REFRESH_MS = 15_000;

	let report = $state<RealtimeReport | null>(null);
	let failed = $state(false);

	$effect(() => {
		const url = endpoint;
		let timer: ReturnType<typeof setTimeout> | undefined;
		let controller: AbortController | undefined;

		async function refresh() {
			clearTimeout(timer);
			if (document.visibilityState !== 'visible') return;
			controller?.abort();
			controller = new AbortController();
			try {
				const response = await fetch(url, { signal: controller.signal });
				if (!response.ok) throw new Error(`HTTP ${response.status}`);
				report = (await response.json()) as RealtimeReport;
				failed = false;
			} catch {
				if (controller.signal.aborted) return;
				failed = true;
			}
			timer = setTimeout(refresh, REFRESH_MS);
		}

		const onVisibility = () => void refresh();
		document.addEventListener('visibilitychange', onVisibility);
		void refresh();
		return () => {
			clearTimeout(timer);
			controller?.abort();
			document.removeEventListener('visibilitychange', onVisibility);
		};
	});

	let peak = $derived(Math.max(1, ...(report?.perMinute ?? [0])));
</script>

<section class="card" aria-live="polite">
	<div class="head">
		<span class="pulse" class:idle={!report?.visitors} aria-hidden="true"></span>
		<h2 class="title">{m.stats_now_title()}</h2>
		{#if failed && report}<span class="stale">{m.stats_now_stale()}</span>{/if}
	</div>
	{#if failed && !report}
		<p class="state">{m.stats_now_unavailable()}</p>
	{:else if !report}
		<p class="state" aria-busy="true">{m.common_loading()}</p>
	{:else}
		<p class="count">
			{formatNumber(report.visitors)}
			<span class="count-label">{m.stats_now_active({ count: report.visitors })}</span>
		</p>
		<div class="bars" role="img" aria-label={m.stats_now_bars()}>
			{#each report.perMinute as views, minute (minute)}
				<span class="bar" style:height="{Math.max(4, (views / peak) * 100)}%" class:empty={views === 0} title={m.stats_labelled({ label: m.stats_minutes_ago({ minutes: 30 - minute }), value: m.dash_n_pageviews({ count: views, formatted: formatNumber(views) }) })}></span>
			{/each}
		</div>
		<p class="axis"><span>{m.stats_minutes_ago({ minutes: 30 })}</span><span>{m.stats_now()}</span></p>
		{#if report.pages.length}
			<ul class="list">
				{#each report.pages.slice(0, 5) as row (row.key)}
					<li><span class="key" title={row.key}>{row.key}</span><span class="value">{formatNumber(row.visitors)}</span></li>
				{/each}
			</ul>
		{/if}
		{#if report.sources.length}
			<p class="sources">
				{report.sources.slice(0, 4).map((row) => rowLabel('source', row.key).label).join(' · ')}
			</p>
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

	.head {
		display: flex;
		align-items: center;
		gap: 8px;
		margin-bottom: 12px;
	}

	.title {
		margin: 0;
		font-size: 15px;
		font-weight: 650;
		letter-spacing: -0.01em;
		color: var(--color-text-primary);
	}

	.stale {
		margin-left: auto;
		font-size: 11.5px;
		color: var(--color-warning);
	}

	.pulse {
		width: 8px;
		height: 8px;
		border-radius: 50%;
		background: var(--color-success);
		box-shadow: 0 0 0 0 color-mix(in srgb, var(--color-success) 50%, transparent);
		animation: pulse 2s ease-out infinite;
	}

	.pulse.idle {
		background: var(--color-text-muted);
		animation: none;
	}

	@keyframes pulse {
		to {
			box-shadow: 0 0 0 8px transparent;
		}
	}

	@media (prefers-reduced-motion: reduce) {
		.pulse {
			animation: none;
		}
	}

	.count {
		display: flex;
		align-items: baseline;
		flex-wrap: wrap;
		gap: 8px;
		margin: 0 0 16px;
		font-size: 30px;
		font-weight: 700;
		letter-spacing: -0.02em;
		line-height: 1.1;
		color: var(--color-text-primary);
		font-variant-numeric: tabular-nums;
	}

	.count-label {
		font-size: 12.5px;
		font-weight: 500;
		letter-spacing: 0;
		color: var(--color-text-secondary);
	}

	.bars {
		display: flex;
		align-items: flex-end;
		gap: 2px;
		height: 48px;
	}

	.bar {
		flex: 1;
		border-radius: 2px;
		background: var(--color-primary);
	}

	.bar.empty {
		background: var(--color-bg-tertiary);
	}

	.axis {
		display: flex;
		justify-content: space-between;
		margin: 6px 0 0;
		font-size: 11px;
		color: var(--color-text-muted);
	}

	.list {
		display: grid;
		gap: 6px;
		margin: 16px 0 0;
		padding: 16px 0 0;
		border-top: 1px solid var(--color-border);
		list-style: none;
		font-size: 13px;
	}

	.list li {
		display: flex;
		justify-content: space-between;
		gap: 12px;
	}

	.key {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		color: var(--color-text-primary);
	}

	.value {
		font-weight: 600;
		font-variant-numeric: tabular-nums;
		color: var(--color-text-primary);
	}

	.sources {
		margin: 12px 0 0;
		font-size: 12px;
		color: var(--color-text-secondary);
	}

	.state {
		margin: 0;
		font-size: 13.5px;
		color: var(--color-text-secondary);
	}
</style>
