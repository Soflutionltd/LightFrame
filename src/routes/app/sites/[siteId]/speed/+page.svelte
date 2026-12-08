<!--
  LIGHTFRAME - Vitesse : notes LightFrame d'une page publiée (vrais visiteurs et contrôles du HTML),
  mesure de labo Google PageSpeed quand la clé est posée (mobile et ordinateur), ce qui la ralentit,
  détail de ses fichiers, évolution des notes, et Core Web Vitals mesurés chez les visiteurs.
-->
<script lang="ts">
	import { page } from '$app/state';
	import { enhance } from '$app/forms';
	import { goto, invalidateAll } from '$app/navigation';
	import { AppTopbar } from '#lib/components/app/index.js';
	import SpeedCompare from '#lib/components/app/speed/SpeedCompare.svelte';
	import SpeedCoverage from '#lib/components/app/speed/SpeedCoverage.svelte';
	import SpeedDetail from '#lib/components/app/speed/SpeedDetail.svelte';
	import SpeedOwnScores from '#lib/components/app/speed/SpeedOwnScores.svelte';
	import SpeedScanCard from '#lib/components/app/speed/SpeedScanCard.svelte';
	import SpeedSite from '#lib/components/app/speed/SpeedSite.svelte';
	import StatsVitals from '#lib/components/app/statistics/StatsVitals.svelte';
	import { Columns, ExternalLink, Gauge, Loader2, Monitor, Pin, PinOff, Smartphone } from '#lib/components/icons.js';
	import {
		SPEED_SAVED_METRICS,
		SPEED_STRATEGIES,
		isExternalSpeedPath,
		type SpeedAdvice,
		type SpeedCategory,
		type SpeedMetricId,
		type SpeedSavedMetric,
		type SpeedStrategy
	} from '#lib/types/speed.js';
	import { m } from '#lib/paraglide/messages.js';
	import { getLocale, inSentence } from '#lib/i18n.js';
	import { formatBytes } from '#lib/components/app/speed/format.js';
	import type { ActionData, PageData, SubmitFunction } from './$types';

	let { data, form }: { data: PageData; form: ActionData } = $props();

	let siteId = $derived(page.params.siteId ?? '');

	const CATEGORY_LABELS: Record<SpeedCategory, () => string> = {
		performance: m.speed_cat_performance,
		accessibility: m.speed_cat_accessibility,
		'best-practices': m.speed_cat_best_practices,
		seo: m.speed_cat_seo
	};

	const METRIC_LABELS: Array<{ id: SpeedMetricId; label: () => string; hint: () => string }> = [
		{ id: 'fcp', label: m.vitals_fcp, hint: m.vitals_fcp_hint },
		{ id: 'lcp', label: m.vitals_lcp, hint: m.vitals_lcp_hint },
		{ id: 'tbt', label: m.speed_tbt, hint: m.speed_tbt_hint },
		{ id: 'cls', label: m.vitals_cls, hint: m.vitals_cls_hint },
		{ id: 'si', label: m.speed_si, hint: m.speed_si_hint }
	];

	const STRATEGY_LABELS: Record<SpeedStrategy, () => string> = { mobile: m.stats_device_mobile, desktop: m.stats_device_desktop };

	const locale = getLocale();
	const SLOT = '\u0000';
	const [secretBefore, secretAfter] = m.speed_not_configured_text({ secret: SLOT }).split(SLOT);

	let strategy = $state<SpeedStrategy>('mobile');

	// Onglets du détail d'une page, à la façon d'un rapport d'audit : chacun répond à une question.
	type SpeedTab = 'summary' | 'advice' | 'network' | 'film' | 'history';
	const TABS: Array<{ id: SpeedTab; label: () => string }> = [
		{ id: 'summary', label: m.speed_tab_summary },
		{ id: 'advice', label: m.speed_tab_advice },
		{ id: 'network', label: m.speed_tab_network },
		{ id: 'film', label: m.speed_tab_film },
		{ id: 'history', label: m.speed_tab_history }
	];
	let tab = $state<SpeedTab>('summary');
	let submitting = $state(false);

	let available = $derived(data.available ? data : null);
	let audit = $derived(available?.latest[strategy] ?? null);
	let metricFilter = $state<SpeedSavedMetric | null>(null);
	let allSpeedAdvice = $derived(audit?.advice.filter((advice) => advice.category === 'performance') ?? []);
	// Le filtre n'est proposé que si l'analyse dit quelles mesures chaque conseil améliore.
	let filterMetrics = $derived(SPEED_SAVED_METRICS.filter((metric) => allSpeedAdvice.some((advice) => advice.metrics?.includes(metric))));
	// Sans choix à offrir (une seule mesure, ou une autre page), aucun filtre ne reste actif en silence.
	let activeFilter = $derived(metricFilter && filterMetrics.length > 1 && filterMetrics.includes(metricFilter) ? metricFilter : null);
	let speedAdvice = $derived(activeFilter ? allSpeedAdvice.filter((advice) => advice.metrics?.includes(activeFilter)) : allSpeedAdvice);
	let otherAdvice = $derived(audit?.advice.filter((advice) => advice.category !== 'performance') ?? []);
	let external = $derived(Boolean(available?.selected && isExternalSpeedPath(available.selected.path)));
	let canAnalyze = $derived(
		Boolean(available?.configured && available.selected && (external ? available.canMeasureExternal : available.origin))
	);
	let measuredUrl = $derived.by(() => {
		if (!available?.selected) return null;
		if (external) return available.selected.path;
		return available.origin ? new URL(available.selected.path, available.origin).href : null;
	});
	let reportUrl = $derived(
		measuredUrl ? `https://pagespeed.web.dev/report?url=${encodeURIComponent(measuredUrl)}&form_factor=${strategy}` : null
	);
	let pinning = $state(false);

	function level(score: number | null): 'good' | 'average' | 'poor' | 'none' {
		if (score === null) return 'none';
		return score >= 90 ? 'good' : score >= 50 ? 'average' : 'poor';
	}

	function formatDate(iso: string): string {
		return new Intl.DateTimeFormat(locale, {
			day: 'numeric',
			month: 'short',
			year: 'numeric',
			hour: '2-digit',
			minute: '2-digit'
		}).format(new Date(iso));
	}

	function savingsLabel(advice: SpeedAdvice): string | null {
		if (advice.display) return advice.display;
		if (advice.savingsMs > 0) return `${new Intl.NumberFormat(locale).format(advice.savingsMs)} ms`;
		if (advice.savingsBytes > 0) return m.speed_kib({ value: new Intl.NumberFormat(locale).format(Math.round(advice.savingsBytes / 1024)) });
		return null;
	}

	const CHART = { width: 640, height: 180, padX: 32, padY: 16 };

	let chart = $derived.by(() => {
		const points = (available?.history ?? []).filter((point) => point.performance !== null);
		if (points.length < 2) return null;
		const times = points.map((point) => new Date(point.createdAt).getTime());
		const min = Math.min(...times);
		const span = Math.max(Math.max(...times) - min, 1);
		const x = (time: number) => CHART.padX + ((time - min) / span) * (CHART.width - CHART.padX * 2);
		const y = (score: number) => CHART.padY + (1 - score / 100) * (CHART.height - CHART.padY * 2);
		return SPEED_STRATEGIES.map((name) => {
			const dots = points
				.filter((point) => point.strategy === name)
				.map((point) => ({
					x: x(new Date(point.createdAt).getTime()),
					y: y(point.performance ?? 0),
					score: point.performance ?? 0,
					date: point.createdAt
				}));
			return { strategy: name, dots, line: dots.map((dot) => `${dot.x.toFixed(1)},${dot.y.toFixed(1)}`).join(' ') };
		});
	});

	// Courbe du poids transféré, sur les analyses dont le détail est enregistré : de zéro au poids le plus lourd.
	let weightChart = $derived.by(() => {
		const points = (available?.history ?? []).flatMap((point) => (point.bytes === null ? [] : [{ ...point, bytes: point.bytes }]));
		if (points.length < 2) return null;
		const times = points.map((point) => new Date(point.createdAt).getTime());
		const min = Math.min(...times);
		const span = Math.max(Math.max(...times) - min, 1);
		const top = Math.max(...points.map((point) => point.bytes), 1);
		const x = (time: number) => CHART.padX + ((time - min) / span) * (CHART.width - CHART.padX * 2);
		const y = (bytes: number) => CHART.padY + (1 - bytes / top) * (CHART.height - CHART.padY * 2);
		const series = SPEED_STRATEGIES.map((name) => {
			const dots = points
				.filter((point) => point.strategy === name)
				.map((point) => ({ x: x(new Date(point.createdAt).getTime()), y: y(point.bytes), bytes: point.bytes, date: point.createdAt }));
			return { strategy: name, dots, line: dots.map((dot) => `${dot.x.toFixed(1)},${dot.y.toFixed(1)}`).join(' ') };
		});
		return { series, top, baseline: y(0), ceiling: y(top) };
	});

	const yTicks = [100, 90, 50, 0].map((score) => ({
		score,
		y: CHART.padY + (1 - score / 100) * (CHART.height - CHART.padY * 2)
	}));

	const onAnalyze: SubmitFunction = () => {
		submitting = true;
		return async ({ result, update }) => {
			await update({ reset: false });
			submitting = false;
			// Une adresse externe tout juste mesurée devient la page affichée.
			const measured = result.type === 'success' && result.data && 'path' in result.data ? result.data.path : null;
			if (measured && measured !== available?.selected?.path) {
				await goto(`?path=${encodeURIComponent(measured)}`, { replace: true, reset: false });
			}
		};
	};

	const REFRESH_MS = 60_000;
	// Passages d'une analyse encore à faire, ou mesures du site en file : la page se rafraîchit seule.
	let pendingRuns = $derived(
		Object.values(available?.latest ?? {}).some((latest) => latest.runs < latest.runsTarget) || (available?.queued ?? 0) > 0
	);

	// Tant que des passages restent à faire, la page se met à jour seule.
	$effect(() => {
		if (!pendingRuns) return;
		const timer = setInterval(() => void invalidateAll(), REFRESH_MS);
		return () => clearInterval(timer);
	});

	const onPin: SubmitFunction = () => {
		pinning = true;
		return async ({ update }) => {
			await update();
			pinning = false;
		};
	};
</script>

<svelte:head>
	<title>{m.nav_speed()} — Lightframe</title>
</svelte:head>

<AppTopbar
	title={m.nav_speed()}
	description={m.speed_description()}
	{siteId}
	siteSlug={data.siteSlug}
	monoSite={data.monoSite}
/>

<div class="wrap">
	{#if !available}
		<p class="notice" role="status">
			{m.speed_no_db()}
		</p>
	{:else}
		{#if !available.configured}
			<div class="notice notice-info" role="status">
				<p class="notice-title">{m.speed_not_configured()}</p>
				<p>{secretBefore}<code>PAGESPEED_API_KEY</code>{secretAfter}</p>
			</div>
		{:else if !available.origin}
			<p class="notice notice-info" role="status">
				{m.speed_local_origin()}
			</p>
		{/if}

		{#if available.targets.length === 0}
			<div class="empty">
				<Gauge size={26} />
				<p class="empty-title">{m.speed_no_pages()}</p>
				<p class="empty-text">{m.speed_no_pages_text()}</p>
			</div>
		{:else}
			<div class="toolbar">
				<form class="picker" method="GET" data-sveltekit-replacestate data-sveltekit-noscroll>
					<label for="speed-path">{m.speed_page()}</label>
					<select id="speed-path" name="path" onchange={(event) => event.currentTarget.form?.requestSubmit()}>
						<option value="" selected={!available.selected}>{m.speed_site_all()}</option>
						{#each [{ kind: 'page', label: m.nav_pages() }, { kind: 'artwork', label: m.ext_gallery_nav() }, { kind: 'external', label: m.speed_external_group() }, { kind: 'archived', label: m.speed_archived_group() }] as group (group.kind)}
							{@const options = available.targets.filter((target) => target.kind === group.kind)}
							{#if options.length}
								<optgroup label={group.label}>
									{#each options as target (target.path)}
										<option value={target.path} selected={target.path === available.selected?.path}>
											{target.kind === 'external' || target.kind === 'archived' ? target.path : `${target.label} (${target.path})`}
										</option>
									{/each}
								</optgroup>
							{/if}
						{/each}
					</select>
				</form>

				<a class="compare-link" class:active={Boolean(available.compare)} href={available.compare ? '?' : '?compare=1'} aria-current={available.compare ? 'page' : undefined} data-sveltekit-noscroll>
					<Columns size={14} />
					{m.speed_compare()}
				</a>

				{#if available.selected}
					<form method="POST" action="?/analyze" use:enhance={onAnalyze}>
						<input type="hidden" name="path" value={available.selected.path} />
						<button type="submit" class="analyze" disabled={!canAnalyze || submitting}>
							{#if submitting}
								<span class="spin"><Loader2 size={15} /></span>
								{m.speed_analyzing()}
							{:else}
								<Gauge size={15} />
								{m.speed_analyze()}
							{/if}
						</button>
					</form>
				{/if}
			</div>

			{#if submitting}
				<p class="hint" role="status">{m.speed_wait_hint()}</p>
			{/if}
			{#if form?.message}
				<p class="notice" role="alert">{form.message}</p>
			{:else if form?.warning}
				<p class="notice notice-info" role="status">{m.speed_partial({ warning: form.warning })}</p>
			{/if}
			{#if available.stale && !submitting}
				<p class="notice notice-info" role="status">
					{m.speed_stale()}
				</p>
			{/if}

			{#if available.compare}
				<SpeedCompare {siteId} options={available.compare.options} a={available.compare.a} b={available.compare.b} comparison={available.compare.comparison} canShare={available.canShare}
					shares={available.shares}
					created={form?.shareId && form.shareUrl ? { id: form.shareId, url: form.shareUrl } : null}
				/>
			{:else if !available.selected}
				<SpeedSite
					pages={available.sitePages}
					vitals={available.vitals.summary}
					field={available.fieldSite}
					days={available.vitalsDays}
					canMeasure={Boolean(available.configured && available.origin)}
					queued={available.queued}
					batch={available.scanBatch}
				/>
			{:else}
			<div class="strategies" role="group" aria-label={m.speed_device()}>
				{#each SPEED_STRATEGIES as name (name)}
					<button
						type="button"
						class="strategy"
						class:active={strategy === name}
						aria-pressed={strategy === name}
						onclick={() => (strategy = name)}
					>
						{#if name === 'mobile'}<Smartphone size={14} />{:else}<Monitor size={14} />{/if}
						{STRATEGY_LABELS[name]()}
						{#if available.latest[name]}
							<span class="strategy-score score-{level(available.latest[name]?.scores.performance ?? null)}">
								{available.latest[name]?.scores.performance ?? '-'}
							</span>
						{/if}
					</button>
				{/each}
			</div>

			<div class="tabs" role="group" aria-label={m.speed_tabs_aria()}>
				{#each TABS as entry (entry.id)}
					<button type="button" class="tab" class:active={tab === entry.id} aria-pressed={tab === entry.id} onclick={() => (tab = entry.id)}>
						{entry.label()}
					</button>
				{/each}
			</div>

			{#if tab === 'summary' && available.fieldPage}
				<SpeedOwnScores
					field={available.fieldPage[strategy]}
					fieldSite={available.fieldSite[strategy]}
					html={available.scan?.scores ?? null}
					lab={audit?.scores ?? null}
					labTitle={m.speed_own_lab_title({ device: inSentence(STRATEGY_LABELS[strategy]()) })}
					days={available.vitalsDays}
				/>
			{/if}

			{#if !audit && tab !== 'history' && (tab !== 'summary' || available.configured)}
				<div class="empty">
					<Gauge size={26} />
					<p class="empty-title">{m.speed_not_analyzed({ device: inSentence(STRATEGY_LABELS[strategy]()) })}</p>
					<p class="empty-text">
						{canAnalyze ? m.speed_not_analyzed_can() : m.speed_not_analyzed_cannot()}
					</p>
				</div>
			{:else if audit}
				{#if tab === 'summary'}
				<section class="scores" aria-label={m.speed_scores()}>
					{#each Object.entries(CATEGORY_LABELS) as [category, label] (category)}
						{@const score = audit.scores[category as SpeedCategory]}
						<div class="score-card">
							<svg class="gauge score-{level(score)}" viewBox="0 0 64 64" aria-hidden="true">
								<circle class="gauge-track" cx="32" cy="32" r="28" />
								<circle
									class="gauge-value"
									cx="32"
									cy="32"
									r="28"
									pathLength="100"
									stroke-dasharray="{score ?? 0} 100"
								/>
							</svg>
							<span class="score-value score-{level(score)}">{score ?? '-'}</span>
							<span class="score-label">{label()}</span>
						</div>
					{/each}
				</section>
				<p class="legend">
					<span class="dot dot-poor"></span>{m.speed_range({ from: 0, to: 49 })}
					<span class="dot dot-average"></span>{m.speed_range({ from: 50, to: 89 })}
					<span class="dot dot-good"></span>{m.speed_range({ from: 90, to: 100 })}
					<span class="meta">
						{m.speed_analyzed_at({ date: formatDate(audit.createdAt) })}{audit.lighthouseVersion ? `, Lighthouse ${audit.lighthouseVersion}` : ''}
					</span>
				</p>
				<p class="runs">{m.speed_engine_note()}</p>
				<p class="runs" role="status">
					{#if audit.runs < audit.runsTarget}
						{m.speed_runs_pending({ done: audit.runs, total: audit.runsTarget })}
					{:else if audit.range}
						{m.speed_runs_median({ count: audit.runs, low: audit.range.low, high: audit.range.high })}
					{:else}
						{m.speed_runs_single()}
					{/if}
				</p>

				<section class="card">
					<h2 class="card-title">{m.speed_load_metrics()}</h2>
					<ul class="metrics">
						{#each METRIC_LABELS as metric (metric.id)}
							{@const value = audit.metrics[metric.id]}
							<li class="metric" title={metric.hint()}>
								<span class="metric-label">
									<span class="dot dot-{level(value?.score == null ? null : value.score * 100)}"></span>
									{metric.label()}
								</span>
								<span class="metric-value">{value?.display ?? '-'}</span>
							</li>
						{/each}
					</ul>
				</section>

				{/if}

				{#if tab === 'advice'}
				<section class="card">
					<div class="card-head">
						<h2 class="card-title">{m.speed_slowing()}</h2>
						{#if reportUrl}
							<a class="report-link" href={reportUrl} target="_blank" rel="noopener noreferrer">
								{m.speed_full_report()} <ExternalLink size={13} />
							</a>
						{/if}
					</div>
					{#if filterMetrics.length > 1}
						<div class="filters" role="group" aria-label={m.speed_filter_aria()}>
							<button type="button" class="filter" class:active={activeFilter === null} aria-pressed={activeFilter === null} onclick={() => (metricFilter = null)}>
								{m.speed_filter_all()}
							</button>
							{#each filterMetrics as metric (metric)}
								<button type="button" class="filter" class:active={activeFilter === metric} aria-pressed={activeFilter === metric} onclick={() => (metricFilter = metric)}>
									{metric}
								</button>
							{/each}
						</div>
					{/if}
					{#if allSpeedAdvice.length === 0}
						<p class="state">{m.speed_nothing_slow()}</p>
					{:else if speedAdvice.length === 0}
						<p class="state">{m.speed_filter_none()}</p>
					{:else}
						<ol class="advice">
							{#each speedAdvice as advice (advice.id)}
								{@const savings = savingsLabel(advice)}
								<li>
									<p class="advice-title">
										<span>
											{advice.title}
											{#each advice.metrics ?? [] as metric (metric)}<span class="category metric-tag">{metric}</span>{/each}
										</span>
										{#if savings}<span class="savings">{savings}</span>{/if}
									</p>
									{#if advice.description}<p class="advice-text">{advice.description}</p>{/if}
								</li>
							{/each}
						</ol>
					{/if}

					{#if otherAdvice.length}
						<h3 class="subtitle">{m.speed_other_points()}</h3>
						<ul class="advice">
							{#each otherAdvice as advice (advice.id)}
								<li>
									<p class="advice-title">
										{advice.title}
										<span class="category">{CATEGORY_LABELS[advice.category]()}</span>
									</p>
									{#if advice.description}<p class="advice-text">{advice.description}</p>{/if}
								</li>
							{/each}
						</ul>
					{/if}
				</section>

				{/if}

				{#key audit.id}
					<SpeedDetail {audit} {siteId} media={available.media} section={tab} />
				{/key}
			{/if}

			{#if !external && tab === 'advice'}
				<SpeedScanCard scan={available.scan} path={available.selected.path} />
			{/if}

			{#if tab === 'history'}
			<section class="card">
				<div class="card-head">
					<h2 class="card-title">{m.speed_trend()}</h2>
					<div class="chart-legend" aria-hidden="true">
						<span><span class="swatch swatch-mobile"></span>{m.stats_device_mobile()}</span>
						<span><span class="swatch swatch-desktop"></span>{m.stats_device_desktop()}</span>
					</div>
				</div>
				{#if chart}
					<svg class="chart" viewBox="0 0 {CHART.width} {CHART.height}" role="img" aria-label={m.speed_chart_aria()}>
						{#each yTicks as tick (tick.score)}
							<line class="grid-line" x1={CHART.padX} x2={CHART.width - CHART.padX} y1={tick.y} y2={tick.y} />
							<text class="tick" x={CHART.padX - 8} y={tick.y + 4}>{tick.score}</text>
						{/each}
						{#each chart as serie (serie.strategy)}
							{#if serie.dots.length > 1}
								<polyline class="line line-{serie.strategy}" points={serie.line} />
							{/if}
							{#each serie.dots as dot (dot.date)}
								<circle class="point line-{serie.strategy}" cx={dot.x} cy={dot.y} r="3.5">
									<title>{m.speed_point_title({ device: STRATEGY_LABELS[serie.strategy](), score: dot.score, date: formatDate(dot.date) })}</title>
								</circle>
							{/each}
						{/each}
					</svg>
				{:else}
					<p class="state">{m.speed_chart_empty()}</p>
				{/if}

				{#if weightChart}
					<h3 class="subtitle">{m.speed_weight_trend()}</h3>
					<svg class="chart" viewBox="0 0 {CHART.width} {CHART.height}" role="img" aria-label={m.speed_weight_chart_aria()}>
						<line class="grid-line" x1={CHART.padX} x2={CHART.width - CHART.padX} y1={weightChart.ceiling} y2={weightChart.ceiling} />
						<line class="grid-line" x1={CHART.padX} x2={CHART.width - CHART.padX} y1={weightChart.baseline} y2={weightChart.baseline} />
						<text class="tick tick-start" x={CHART.padX} y={weightChart.ceiling - 5}>{formatBytes(weightChart.top)}</text>
						{#each weightChart.series as serie (serie.strategy)}
							{#if serie.dots.length > 1}
								<polyline class="line line-{serie.strategy}" points={serie.line} />
							{/if}
							{#each serie.dots as dot (dot.date)}
								<circle class="point line-{serie.strategy}" cx={dot.x} cy={dot.y} r="3.5">
									<title>{m.speed_weight_point_title({ device: STRATEGY_LABELS[serie.strategy](), size: formatBytes(dot.bytes), date: formatDate(dot.date) })}</title>
								</circle>
							{/each}
						{/each}
					</svg>
				{/if}
			</section>

			<section class="card">
				<h2 class="card-title">{m.speed_pinned_title()}</h2>
				<p class="state">{m.speed_pinned_hint()}</p>
				{#if available.pinned.length}
					<ul class="pinned">
						{#each available.pinned as snapshot (snapshot.id)}
							<li>
								<span class="pinned-label">{snapshot.pinnedLabel}</span>
								<span class="pinned-meta">
									{STRATEGY_LABELS[snapshot.strategy]()}, {formatDate(snapshot.createdAt)}
								</span>
								<span class="strategy-score score-{level(snapshot.scores.performance)}">{snapshot.scores.performance ?? '-'}</span>
								<form method="POST" action="?/unpin" use:enhance>
									<input type="hidden" name="id" value={snapshot.id} />
									<button type="submit" class="ghost" aria-label={m.speed_unpin_aria({ label: snapshot.pinnedLabel ?? '' })}>
										<PinOff size={13} />
										{m.speed_unpin()}
									</button>
								</form>
							</li>
						{/each}
					</ul>
				{/if}
				{#if available.latest.mobile || available.latest.desktop}
					<form class="inline-form" method="POST" action="?/pin" use:enhance={onPin}>
						<input type="hidden" name="path" value={available.selected.path} />
						<label for="speed-pin-label">{m.speed_pin_label()}</label>
						<input id="speed-pin-label" name="label" type="text" maxlength="60" required placeholder={m.speed_pin_placeholder()} />
						<button type="submit" class="ghost" disabled={pinning}>
							<Pin size={13} />
							{m.speed_pin()}
						</button>
					</form>
				{/if}
			</section>
			{/if}
			{/if}
		{/if}

		{#if available.canMeasureExternal && available.configured}
			<section class="card">
				<h2 class="card-title">{m.speed_external_title()}</h2>
				<p class="state">{m.speed_external_hint()}</p>
				<form class="inline-form" method="POST" action="?/analyze" use:enhance={onAnalyze}>
					<label for="speed-external">{m.speed_external_label()}</label>
					<input id="speed-external" name="path" type="url" required maxlength="2000" placeholder="https://www.example.com/" />
					<button type="submit" class="ghost" disabled={submitting}>
						<Gauge size={13} />
						{m.speed_analyze()}
					</button>
				</form>
			</section>
		{/if}

		<StatsVitals summary={available.vitals.summary} pages={available.vitals.pages} />
		<SpeedCoverage coverage={available.coverage} />
		<p class="footnote">
			{m.speed_footnote({ days: available.vitalsDays })}
		</p>
	{/if}
</div>

<style>
	.wrap {
		display: flex;
		flex-direction: column;
		gap: 16px;
		padding: 32px 24px 64px;
		/* Pleine largeur, alignée sur la barre du haut ; plafonnée et centrée sur les très grands écrans. */
		width: 100%;
		max-width: 1680px;
		margin: 0 auto;
	}

	.filters {
		display: flex;
		flex-wrap: wrap;
		gap: 6px;
		margin-bottom: 12px;
	}

	.filter {
		min-height: 30px;
		padding: 5px 12px;
		border-radius: 999px;
		border: 1px solid var(--color-border);
		background: transparent;
		color: var(--color-text-secondary);
		font: 600 12px/1 ui-sans-serif, system-ui, sans-serif;
		cursor: pointer;
	}

	.filter.active {
		background: var(--color-primary);
		border-color: var(--color-primary);
		color: var(--color-bg-primary);
	}

	.filter:focus-visible {
		outline: 2px solid var(--color-border-focus);
		outline-offset: 2px;
	}

	.metric-tag {
		margin-left: 6px;
	}

	.tick-start {
		text-anchor: start;
	}

	.tabs {
		display: flex;
		gap: 4px;
		overflow-x: auto;
		border-bottom: 1px solid var(--color-border);
	}

	.tab {
		flex: none;
		min-height: 44px;
		padding: 10px 16px;
		border: none;
		border-bottom: 2px solid transparent;
		margin-bottom: -1px;
		background: transparent;
		color: var(--color-text-secondary);
		font: 600 13.5px/1 ui-sans-serif, system-ui, sans-serif;
		cursor: pointer;
	}

	.tab.active {
		border-bottom-color: var(--color-primary);
		color: var(--color-text-primary);
	}

	.tab:focus-visible {
		outline: 2px solid var(--color-border-focus);
		outline-offset: -2px;
	}

	.runs {
		margin: 0;
		font-size: 12.5px;
		color: var(--color-text-secondary);
	}

	.pinned {
		list-style: none;
		margin: 12px 0 0;
		padding: 0;
		display: flex;
		flex-direction: column;
		gap: 8px;
	}

	.pinned li {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 10px;
		font-size: 13px;
	}

	.pinned-label {
		font-weight: 600;
		color: var(--color-text-primary);
	}

	.pinned-meta {
		flex: 1 1 160px;
		color: var(--color-text-secondary);
	}

	.inline-form {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 10px;
		margin-top: 14px;
	}

	.inline-form label {
		font-size: 13px;
		font-weight: 500;
		color: var(--color-text-secondary);
	}

	.inline-form input[type='text'],
	.inline-form input[type='url'] {
		flex: 1 1 240px;
		min-width: 0;
		max-width: 520px;
		padding: 9px 12px;
		border-radius: 10px;
		border: 1px solid var(--color-border);
		background: var(--color-bg-primary);
		color: var(--color-text-primary);
		font: 500 13px/1.2 ui-sans-serif, system-ui, sans-serif;
	}

	.ghost {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		min-height: 36px;
		padding: 8px 14px;
		border-radius: 999px;
		border: 1px solid var(--color-border);
		background: transparent;
		color: var(--color-text-primary);
		font: 600 12.5px/1 ui-sans-serif, system-ui, sans-serif;
		cursor: pointer;
		transition: background 180ms ease;
	}

	.ghost:hover:not(:disabled) {
		background: var(--color-bg-secondary);
	}

	.ghost:disabled {
		opacity: 0.6;
		cursor: default;
	}

	.toolbar {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: 12px;
	}

	.picker {
		display: flex;
		align-items: center;
		gap: 10px;
		min-width: 0;
		flex: 1 1 320px;
	}

	.picker label {
		font-size: 13px;
		font-weight: 500;
		color: var(--color-text-secondary);
	}

	.picker select {
		flex: 1;
		min-width: 0;
		max-width: 520px;
		padding: 9px 12px;
		border-radius: 10px;
		border: 1px solid var(--color-border);
		background: var(--color-bg-primary);
		color: var(--color-text-primary);
		font: 500 13px/1.2 ui-sans-serif, system-ui, sans-serif;
	}

	.analyze {
		display: inline-flex;
		align-items: center;
		gap: 8px;
		padding: 10px 18px;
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

	.analyze:hover:not(:disabled) {
		opacity: 0.9;
	}

	.analyze:active:not(:disabled) {
		transform: scale(0.98);
	}

	.analyze:disabled {
		opacity: 0.5;
		cursor: not-allowed;
	}

	.spin {
		display: inline-flex;
		animation: spin 900ms linear infinite;
	}

	@keyframes spin {
		to {
			transform: rotate(360deg);
		}
	}

	.compare-link {
		display: inline-flex;
		align-items: center;
		gap: 7px;
		min-height: 38px;
		padding: 9px 16px;
		border-radius: 999px;
		border: 1px solid var(--color-border);
		color: var(--color-text-primary);
		font: 600 13px/1 ui-sans-serif, system-ui, sans-serif;
		text-decoration: none;
		transition: background 180ms ease;
	}

	.compare-link:hover {
		background: var(--color-bg-secondary);
	}

	.compare-link.active {
		background: var(--color-primary);
		border-color: var(--color-primary);
		color: var(--color-bg-primary);
	}

	.compare-link:focus-visible,
	.picker select:focus-visible,
	.analyze:focus-visible,
	.strategy:focus-visible,
	.report-link:focus-visible {
		outline: 2px solid var(--color-border-focus);
		outline-offset: 2px;
	}

	.hint {
		margin: 0;
		font-size: 13px;
		color: var(--color-text-secondary);
	}

	.notice {
		margin: 0;
		padding: 14px 18px;
		border-radius: 12px;
		border: 1px solid rgba(180, 35, 24, 0.25);
		background: rgba(180, 35, 24, 0.06);
		color: var(--color-error);
		font-size: 14px;
		line-height: 1.6;
	}

	.notice-info {
		border-color: var(--color-border);
		background: var(--color-info-bg);
		color: var(--color-text-primary);
		font-size: 13px;
	}

	.notice p {
		margin: 0;
	}

	.notice .notice-title {
		margin-bottom: 4px;
		font-weight: 600;
	}

	.notice code {
		padding: 1px 6px;
		border-radius: 6px;
		background: var(--color-bg-tertiary);
		font-size: 12px;
	}

	.strategies {
		display: inline-flex;
		align-self: flex-start;
		gap: 4px;
		padding: 4px;
		border-radius: 999px;
		border: 1px solid var(--color-border);
		background: var(--color-bg-primary);
	}

	.strategy {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		padding: 8px 16px;
		border: none;
		border-radius: 999px;
		background: transparent;
		color: var(--color-text-secondary);
		font: 500 13px/1 ui-sans-serif, system-ui, sans-serif;
		cursor: pointer;
		transition:
			background 180ms ease,
			color 180ms ease;
	}

	.strategy:hover {
		background: var(--color-bg-tertiary);
		color: var(--color-text-primary);
	}

	.strategy.active {
		background: var(--color-text-primary);
		color: var(--color-bg-primary);
	}

	.strategy-score {
		padding: 2px 7px;
		border-radius: 999px;
		background: var(--color-bg-primary);
		font-size: 11.5px;
		font-weight: 700;
		font-variant-numeric: tabular-nums;
	}

	.scores {
		display: grid;
		grid-template-columns: repeat(4, minmax(0, 1fr));
		gap: 12px;
	}

	.score-card {
		position: relative;
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 10px;
		padding: 20px 16px;
		border-radius: var(--radius-xl);
		border: 1px solid var(--glass-border);
		background: var(--glass-bg);
		box-shadow: inset 0 1px 0 var(--glass-highlight);
	}

	.gauge {
		width: 76px;
		height: 76px;
		transform: rotate(-90deg);
	}

	.gauge-track,
	.gauge-value {
		fill: none;
		stroke-width: 5;
	}

	.gauge-track {
		stroke: var(--color-border);
	}

	.gauge-value {
		stroke: currentColor;
		stroke-linecap: round;
		transition: stroke-dasharray 600ms var(--ease-out);
	}

	.score-value {
		position: absolute;
		top: 20px;
		display: grid;
		place-items: center;
		width: 76px;
		height: 76px;
		font-size: 22px;
		font-weight: 700;
		letter-spacing: -0.02em;
		font-variant-numeric: tabular-nums;
	}

	.score-label {
		font-size: 13px;
		font-weight: 500;
		color: var(--color-text-secondary);
		text-align: center;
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
		color: var(--color-text-muted);
	}

	.legend {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 6px 10px;
		margin: -4px 0 0;
		font-size: 12px;
		color: var(--color-text-secondary);
	}

	.legend .meta {
		margin-left: auto;
		color: var(--color-text-muted);
	}

	.dot {
		display: inline-block;
		flex: none;
		width: 8px;
		height: 8px;
		border-radius: 50%;
		background: var(--color-text-muted);
	}

	.dot-good {
		background: var(--color-success);
	}

	.dot-average {
		background: var(--color-warning);
	}

	.dot-poor {
		background: var(--color-error);
	}

	.card,
	.empty {
		border-radius: 16px;
		border: 1px solid var(--color-border);
		background: var(--color-bg-primary);
	}

	.card {
		padding: 24px;
		min-width: 0;
	}

	.card-head {
		display: flex;
		flex-wrap: wrap;
		align-items: baseline;
		justify-content: space-between;
		gap: 12px;
		margin-bottom: 16px;
	}

	.card-title {
		margin: 0;
		font-size: 15px;
		font-weight: 650;
		letter-spacing: -0.01em;
		color: var(--color-text-primary);
	}

	.card > .card-title {
		margin-bottom: 16px;
	}

	.report-link {
		display: inline-flex;
		align-items: center;
		gap: 4px;
		font-size: 12.5px;
		color: var(--color-text-secondary);
	}

	.metrics {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(200px, 1fr));
		gap: 12px;
		margin: 0;
		padding: 0;
		list-style: none;
	}

	.metric {
		display: flex;
		flex-direction: column;
		gap: 8px;
		padding: 14px 16px;
		border-radius: 12px;
		border: 1px solid var(--color-border);
	}

	.metric-label {
		display: inline-flex;
		align-items: center;
		gap: 8px;
		font-size: 12.5px;
		font-weight: 500;
		color: var(--color-text-secondary);
	}

	.metric-value {
		font-size: 22px;
		font-weight: 700;
		letter-spacing: -0.02em;
		color: var(--color-text-primary);
		font-variant-numeric: tabular-nums;
	}

	.advice {
		display: flex;
		flex-direction: column;
		margin: 0;
		padding: 0;
		list-style: none;
	}

	.advice li {
		padding: 12px 0;
		border-bottom: 1px solid var(--color-border);
	}

	.advice li:last-child {
		border-bottom: none;
	}

	.advice-title {
		display: flex;
		flex-wrap: wrap;
		align-items: baseline;
		justify-content: space-between;
		gap: 4px 12px;
		margin: 0;
		font-size: 13.5px;
		font-weight: 600;
		color: var(--color-text-primary);
	}

	.savings,
	.category {
		font-size: 12px;
		font-weight: 500;
		white-space: nowrap;
		font-variant-numeric: tabular-nums;
	}

	.savings {
		color: var(--color-warning);
	}

	.category {
		color: var(--color-text-muted);
	}

	.advice-text {
		margin: 4px 0 0;
		max-width: 820px;
		font-size: 12.5px;
		line-height: 1.55;
		color: var(--color-text-secondary);
	}

	.subtitle {
		margin: 24px 0 4px;
		font-size: 13px;
		font-weight: 600;
		color: var(--color-text-primary);
	}

	.chart-legend {
		display: flex;
		gap: 16px;
		font-size: 12.5px;
		color: var(--color-text-secondary);
	}

	.chart-legend > span {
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

	.swatch-mobile {
		background: var(--color-primary);
	}

	.swatch-desktop {
		background: var(--color-text-muted);
	}

	.chart {
		display: block;
		width: 100%;
		height: auto;
	}

	.grid-line {
		stroke: var(--color-border);
		stroke-dasharray: 3 4;
	}

	.tick {
		fill: var(--color-text-muted);
		font-size: 11px;
		text-anchor: end;
	}

	.line {
		fill: none;
		stroke-width: 2;
		stroke-linejoin: round;
	}

	.line-mobile {
		stroke: var(--color-primary);
	}

	.line-desktop {
		stroke: var(--color-text-muted);
	}

	.point.line-mobile {
		fill: var(--color-primary);
	}

	.point.line-desktop {
		fill: var(--color-text-muted);
	}

	.state {
		margin: 0;
		padding: 8px 0;
		font-size: 13.5px;
		color: var(--color-text-secondary);
	}

	.empty {
		display: flex;
		flex-direction: column;
		align-items: center;
		padding: 48px 24px;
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

	.footnote {
		margin: 0;
		max-width: 720px;
		font-size: 12.5px;
		line-height: 1.6;
		color: var(--color-text-secondary);
	}

	@media (max-width: 768px) {
		.wrap {
			padding: 24px 16px 48px;
		}

		.scores {
			grid-template-columns: repeat(2, minmax(0, 1fr));
		}

		.legend .meta {
			margin-left: 0;
			flex-basis: 100%;
		}
	}
</style>
