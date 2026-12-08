<!--
  LIGHTFRAME - Comparaison de vitesse partagée : page publique, sans connexion, lue dans une copie
  figée. S'imprime telle quelle (ou s'enregistre en PDF) depuis le navigateur.
-->
<script lang="ts">
	import { Monitor, Printer, Smartphone } from '#lib/components/icons.js';
	import SpeedCompareView from '#lib/components/app/speed/SpeedCompareView.svelte';
	import { SPEED_STRATEGIES, type SpeedStrategy } from '#lib/types/speed.js';
	import { m } from '#lib/paraglide/messages.js';
	import { getLocale } from '#lib/i18n.js';
	import type { PageData } from './$types';

	let { data }: { data: PageData } = $props();

	const STRATEGY_LABELS: Record<SpeedStrategy, () => string> = { mobile: m.stats_device_mobile, desktop: m.stats_device_desktop };
	const dayFormat = new Intl.DateTimeFormat(getLocale(), { day: 'numeric', month: 'long', year: 'numeric' });

	let devices = $derived(SPEED_STRATEGIES.filter((name) => data.share.devices[name]));
	let chosen = $state<SpeedStrategy | null>(null);
	let strategy = $derived(chosen && devices.includes(chosen) ? chosen : devices[0]);
	let device = $derived(strategy ? data.share.devices[strategy] : undefined);
</script>

<svelte:head>
	<title>{m.speed_share_page_title()}</title>
	<meta name="robots" content="noindex, nofollow" />
	<meta name="referrer" content="no-referrer" />
</svelte:head>

<main class="share">
	<header class="top">
		<div>
			<h1>{m.speed_share_page_title()}</h1>
			<p class="intro">{m.speed_share_page_intro({ date: dayFormat.format(new Date(data.share.createdAt)) })}</p>
		</div>
		<div class="tools">
			{#if devices.length > 1}
				<div class="devices" role="group" aria-label={m.speed_device()}>
					{#each devices as name (name)}
						<button type="button" class="chip" class:active={strategy === name} aria-pressed={strategy === name} onclick={() => (chosen = name)}>
							{#if name === 'mobile'}<Smartphone size={13} />{:else}<Monitor size={13} />{/if}
							{STRATEGY_LABELS[name]()}
						</button>
					{/each}
				</div>
			{/if}
			<button type="button" class="chip" onclick={() => window.print()}>
				<Printer size={13} />{m.speed_share_print()}
			</button>
		</div>
	</header>

	{#if device && strategy}
		{#if devices.length === 1}
			<p class="only" role="note">{m.speed_share_only_device({ device: STRATEGY_LABELS[strategy]() })}</p>
		{:else}
			<p class="print-device">{STRATEGY_LABELS[strategy]()}</p>
		{/if}
		<SpeedCompareView a={device.a} b={device.b} comparison={device.comparison} films={device.films} />
	{/if}

	<footer class="foot">{m.speed_share_footer()}</footer>
</main>

<style>
	.share {
		display: flex;
		flex-direction: column;
		gap: 16px;
		width: 100%;
		max-width: 1120px;
		margin: 0 auto;
		padding: 40px 24px 64px;
	}

	.top {
		display: flex;
		flex-wrap: wrap;
		align-items: flex-end;
		justify-content: space-between;
		gap: 16px 24px;
		margin-bottom: 8px;
	}

	h1 {
		margin: 0;
		font-size: 26px;
		font-weight: 650;
		letter-spacing: -0.02em;
		line-height: 1.2;
		color: var(--color-text-primary);
	}

	.intro,
	.only,
	.foot {
		margin: 8px 0 0;
		max-width: 720px;
		font-size: 13px;
		line-height: 1.55;
		color: var(--color-text-secondary);
	}

	.only {
		margin: 0;
	}

	.foot {
		margin-top: 16px;
	}

	.tools,
	.devices {
		display: flex;
		flex-wrap: wrap;
		gap: 6px;
	}

	.tools {
		gap: 6px 16px;
	}

	.chip {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		min-height: 36px;
		padding: 8px 14px;
		border-radius: 999px;
		border: 1px solid var(--color-border);
		background: transparent;
		color: var(--color-text-secondary);
		font: 600 12.5px/1 ui-sans-serif, system-ui, sans-serif;
		cursor: pointer;
	}

	.chip.active {
		background: var(--color-primary);
		border-color: var(--color-primary);
		color: var(--color-bg-primary);
	}

	.chip:focus-visible {
		outline: 2px solid var(--color-border-focus);
		outline-offset: 2px;
	}

	/* L'appareil affiché n'est écrit en toutes lettres que sur papier, où les boutons disparaissent. */
	.print-device {
		display: none;
	}

	@media print {
		/* Aussi précis que les règles du thème sombre, pour que le papier reste blanc jusque dans les marges. */
		:global(html[data-lf-admin][data-theme]),
		:global(html[data-lf-admin][data-theme] body) {
			background: #fff;
			color-scheme: light;
		}

		.share {
			max-width: none;
			padding: 0;
			/* Sur papier : encre sombre sur fond blanc, quel que soit le thème de l'écran. */
			--color-bg-primary: #fff;
			--color-bg-secondary: #f1f2f4;
			--color-border: #d5d8dd;
			--color-text-primary: #111318;
			--color-text-secondary: #4a4f59;
			--color-text-muted: #7b808a;
			--color-primary: #111318;
			--color-success: #0a7f55;
			--color-warning: #a35f00;
			--color-error: #c0262d;
		}

		.tools {
			display: none;
		}

		.print-device {
			display: block;
			margin: 0;
			font-size: 13px;
			font-weight: 650;
			color: var(--color-text-primary);
		}
	}
</style>
