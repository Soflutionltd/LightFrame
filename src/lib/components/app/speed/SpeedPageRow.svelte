<!--
  LIGHTFRAME - Vitesse : une page du site, repliée sur une ligne (défauts, poids, note) et dépliée
  sur ses mesures, ce que le CMS y a relevé et le lien vers son détail complet.
-->
<script lang="ts">
	import { ChevronRight } from '#lib/components/icons.js';
	import type { SpeedMetricId, SpeedRuleId, SpeedSitePage, SpeedStrategy } from '#lib/types/speed.js';
	import { m } from '#lib/paraglide/messages.js';
	import { formatBytes, level } from './format';

	let { page, strategy, scanned = false }: { page: SpeedSitePage; strategy: SpeedStrategy; scanned?: boolean } = $props();

	const RULE_TITLES: Record<SpeedRuleId, () => string> = {
		'image-unsized': m.speed_rule_image_unsized_title,
		'image-eager': m.speed_rule_image_eager_title,
		'image-no-srcset': m.speed_rule_image_no_srcset_title,
		'image-legacy-format': m.speed_rule_image_legacy_format_title,
		'script-blocking': m.speed_rule_script_blocking_title,
		'script-third-party': m.speed_rule_script_third_party_title,
		'style-blocking': m.speed_rule_style_blocking_title,
		'font-preload-crossorigin': m.speed_rule_font_preload_crossorigin_title
	};

	const METRICS: Array<{ id: SpeedMetricId; label: () => string }> = [
		{ id: 'lcp', label: m.vitals_lcp },
		{ id: 'tbt', label: m.speed_tbt },
		{ id: 'cls', label: m.vitals_cls }
	];

	let measure = $derived(page.measures[strategy] ?? null);
	/** Note Performance des vrais visiteurs de la page ; la mesure de labo de Google est rappelée dépliée. */
	let score = $derived(page.field[strategy].score);
	let labScore = $derived(measure?.scores.performance ?? null);
	let weight = $derived(measure?.bytes ?? null);
</script>

<details class="row" class:scanned>
	<summary>
		<span class="chevron"><ChevronRight size={14} /></span>
		<span class="name">
			<span class="label">{page.label}</span>
			<span class="path">{page.path}</span>
		</span>
		{#if page.issues === null}
			<span class="pill">{m.speed_row_not_scanned()}</span>
		{:else if page.issues === 0}
			<span class="pill pill-good">{m.speed_row_no_issue()}</span>
		{:else}
			<span class="pill pill-warn">{m.speed_row_issues({ count: page.issues })}</span>
		{/if}
		<span class="weight"><span class="sr-only">{m.speed_col_size()}</span>{weight === null ? '-' : formatBytes(weight)}</span>
		<span class="score score-{level(score)}"><span class="sr-only">{m.speed_cat_performance()}</span>{score ?? '-'}</span>
	</summary>

	<div class="body">
		{#if labScore !== null}
			<p class="counts">{m.speed_own_row_lab({ score: labScore })}</p>
		{/if}
		{#if measure}
			<ul class="facts">
				{#each METRICS as metric (metric.id)}
					{#if measure.metrics[metric.id]}
						<li><span>{metric.label()}</span><strong>{measure.metrics[metric.id]}</strong></li>
					{/if}
				{/each}
			</ul>
		{/if}
		{#if page.scan}
			<p class="counts">
				{m.speed_scan_counts({ images: page.scan.images, scripts: page.scan.scripts, stylesheets: page.scan.stylesheets, size: formatBytes(page.scan.htmlBytes) })}
			</p>
			{#if page.scan.issues.length > 0}
				<ul class="issues">
					{#each page.scan.issues as issue (issue.rule)}
						<li><span>{RULE_TITLES[issue.rule]()}</span><strong>{issue.resources.length}</strong></li>
					{/each}
				</ul>
			{/if}
		{/if}
		<a class="detail" href="?path={encodeURIComponent(page.path)}">{m.speed_row_detail()}</a>
	</div>
</details>

<style>
	.row {
		border-top: 1px solid var(--color-border);
	}

	summary {
		display: flex;
		align-items: center;
		gap: 12px;
		padding: 11px 0;
		cursor: pointer;
		list-style: none;
		font-size: 13px;
		color: var(--color-text-primary);
	}

	summary::-webkit-details-marker {
		display: none;
	}

	summary:focus-visible,
	.detail:focus-visible {
		outline: 2px solid var(--color-border-focus);
		outline-offset: 2px;
		border-radius: 6px;
	}

	.chevron {
		display: inline-flex;
		color: var(--color-text-secondary);
		transition: transform 180ms ease;
	}

	.row[open] .chevron {
		transform: rotate(90deg);
	}

	.name {
		flex: 1;
		min-width: 0;
	}

	.label {
		display: block;
		font-weight: 600;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.path {
		display: block;
		font-size: 12px;
		color: var(--color-text-secondary);
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.pill {
		flex: none;
		padding: 3px 10px;
		border-radius: 999px;
		background: var(--color-bg-secondary);
		font-size: 12px;
		color: var(--color-text-secondary);
		white-space: nowrap;
	}

	.pill-good {
		color: var(--color-success);
	}

	.pill-warn {
		color: var(--color-warning);
		font-weight: 600;
	}

	.weight {
		flex: none;
		width: 76px;
		text-align: right;
		font-variant-numeric: tabular-nums;
	}

	.score {
		flex: none;
		width: 32px;
		text-align: right;
		font-weight: 650;
		font-variant-numeric: tabular-nums;
	}

	.sr-only {
		position: absolute;
		width: 1px;
		height: 1px;
		overflow: hidden;
		clip-path: inset(50%);
		white-space: nowrap;
	}

	.score-good {
		color: var(--color-success);
	}

	.score-average {
		color: var(--color-warning);
	}

	.score-poor {
		color: var(--color-error);
	}

	.score-none {
		color: var(--color-text-secondary);
	}

	/* Une page tout juste relue se signale un instant pendant l'analyse du site. */
	.scanned summary {
		animation: scanned 900ms ease;
	}

	@keyframes scanned {
		from {
			background: var(--color-bg-secondary);
		}
	}

	.body {
		margin: 0 0 12px 26px;
		padding: 14px 16px;
		border-radius: 12px;
		background: var(--color-bg-secondary);
		font-size: 13px;
		color: var(--color-text-primary);
	}

	.facts,
	.issues {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(220px, 1fr));
		gap: 6px 24px;
		margin: 0;
		padding: 0;
		list-style: none;
	}

	.facts li,
	.issues li {
		display: flex;
		justify-content: space-between;
		gap: 12px;
	}

	.facts span,
	.issues span,
	.counts {
		color: var(--color-text-secondary);
	}

	.counts {
		margin: 10px 0;
		line-height: 1.5;
	}

	.issues strong {
		color: var(--color-warning);
	}

	.detail {
		display: inline-block;
		margin-top: 12px;
		font-weight: 600;
		color: var(--color-text-primary);
		text-decoration: underline;
		text-underline-offset: 3px;
	}

	@media (max-width: 640px) {
		.weight {
			display: none;
		}

		.body {
			margin-left: 0;
		}
	}

	@media (prefers-reduced-motion: reduce) {
		.chevron {
			transition: none;
		}

		.scanned summary {
			animation: none;
		}
	}
</style>
