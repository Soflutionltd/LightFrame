<!--
  LIGHTFRAME - Vitesse : comparaison de deux mesures côte à côte (deux sites, ou la même page avant
  et après). Résumé en clair, notes, mesures du chargement, poids, et les deux films lus ensemble.
  B est jugé face à A ; un écart dans le bruit d'une mesure est dit équivalent.
-->
<script lang="ts">
	import { Loader2, Monitor, Pause, Play, Smartphone } from '#lib/components/icons.js';
	import {
		SPEED_CATEGORIES,
		SPEED_STRATEGIES,
		type SpeedAudit,
		type SpeedCategory,
		type SpeedCompareLine,
		type SpeedCompareOption,
		type SpeedCompareWarning,
		type SpeedComparison,
		type SpeedDelta,
		type SpeedFilm,
		type SpeedMetricId,
		type SpeedResourceType,
		type SpeedStrategy,
		type SpeedVerdict
	} from '#lib/types/speed.js';
	import { m } from '#lib/paraglide/messages.js';
	import { getLocale } from '#lib/i18n.js';
	import { formatBytes, formatMs, level } from './format';

	type Side = { key: string; audits: Partial<Record<SpeedStrategy, SpeedAudit>> } | null;

	let {
		siteId,
		options,
		a,
		b,
		comparison
	}: {
		siteId: string;
		options: SpeedCompareOption[];
		a: Side;
		b: Side;
		comparison: Partial<Record<SpeedStrategy, SpeedComparison>>;
	} = $props();

	const STRATEGY_LABELS: Record<SpeedStrategy, () => string> = { mobile: m.stats_device_mobile, desktop: m.stats_device_desktop };
	const CATEGORY_LABELS: Record<SpeedCategory, () => string> = {
		performance: m.speed_cat_performance,
		accessibility: m.speed_cat_accessibility,
		'best-practices': m.speed_cat_best_practices,
		seo: m.speed_cat_seo
	};
	const METRICS: Array<{ id: SpeedMetricId; label: () => string }> = [
		{ id: 'fcp', label: m.vitals_fcp },
		{ id: 'lcp', label: m.vitals_lcp },
		{ id: 'tbt', label: m.speed_tbt },
		{ id: 'cls', label: m.vitals_cls },
		{ id: 'si', label: m.speed_si }
	];
	const TYPE_LABELS: Record<SpeedResourceType, () => string> = {
		document: m.speed_type_document,
		stylesheet: m.speed_type_stylesheet,
		script: m.speed_type_script,
		image: m.speed_type_image,
		font: m.speed_type_font,
		media: m.speed_type_media,
		other: m.speed_type_other
	};
	const GROUPS: Array<{ kind: SpeedCompareOption['kind']; label: () => string }> = [
		{ kind: 'page', label: m.nav_pages },
		{ kind: 'external', label: m.speed_external_group },
		{ kind: 'snapshot', label: m.speed_pinned_title }
	];
	const VERDICT_LABELS: Record<Exclude<SpeedVerdict, 'unknown'>, () => string> = {
		better: m.speed_cmp_better,
		worse: m.speed_cmp_worse,
		equal: m.speed_cmp_equal
	};
	const WARNINGS: Record<SpeedCompareWarning, () => string> = {
		'lighthouse-version': m.speed_cmp_warn_version,
		runs: m.speed_cmp_warn_runs,
		'no-detail': m.speed_cmp_warn_detail
	};

	const locale = getLocale();
	const clsFormat = new Intl.NumberFormat(locale, { maximumFractionDigits: 2 });
	const integer = new Intl.NumberFormat(locale);

	let strategy = $state<SpeedStrategy>('mobile');
	let left = $derived(a?.audits[strategy] ?? null);
	let right = $derived(b?.audits[strategy] ?? null);
	let result = $derived(comparison[strategy] ?? null);
	let same = $derived(Boolean(a && b && a.key === b.key));

	function labelOf(key: string | undefined): string {
		return options.find((option) => option.key === key)?.label ?? '';
	}

	function formatDate(iso: string): string {
		return new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }).format(new Date(iso));
	}

	function lineText(line: SpeedCompareLine): string {
		if (line.code === 'score') {
			if (line.verdict === 'equal') return m.speed_cmp_score_equal();
			return line.verdict === 'better' ? m.speed_cmp_score_better({ points: line.points }) : m.speed_cmp_score_worse({ points: line.points });
		}
		if (line.code === 'lcp') {
			if (line.verdict === 'equal') return m.speed_cmp_lcp_equal();
			return line.verdict === 'better' ? m.speed_cmp_lcp_better({ time: formatMs(line.ms) }) : m.speed_cmp_lcp_worse({ time: formatMs(line.ms) });
		}
		if (line.verdict === 'equal') return m.speed_cmp_weight_equal();
		return line.verdict === 'better' ? m.speed_cmp_weight_better({ size: formatBytes(line.bytes) }) : m.speed_cmp_weight_worse({ size: formatBytes(line.bytes) });
	}

	type Unit = 'ms' | 'cls' | 'bytes' | 'count';

	function formatValue(value: number | null, unit: Unit): string {
		if (value === null) return '-';
		if (unit === 'ms') return formatMs(Math.round(value));
		if (unit === 'cls') return clsFormat.format(value);
		if (unit === 'bytes') return formatBytes(value);
		return integer.format(value);
	}

	/** Écart signé, dans l'unité de la ligne : « + 1,2 s », « - 340 Kio ». */
	function formatDelta(delta: SpeedDelta, unit: Unit): string {
		if (delta.delta === null) return '-';
		const size = formatValue(Math.abs(delta.delta), unit);
		// Un écart qui s'arrondit à zéro s'écrit sans signe.
		if (size === formatValue(0, unit)) return size;
		return `${delta.delta > 0 ? '+' : '-'} ${size}`;
	}

	// Films : relus dans le rapport gardé de chaque mesure, puis lus ensemble image par image.
	const FRAME_MS = 650;
	type Clip = { ms: number; data: string; final: boolean };
	let films = $state<{ a: Clip[]; b: Clip[] } | null>(null);
	let filmLoading = $state(false);
	let filmMissing = $state(false);
	let frameIndex = $state(0);
	let playing = $state(false);
	let filmKey = $derived(left && right && left.hasReport && right.hasReport ? `${left.id}|${right.id}` : null);
	let frameCount = $derived(films ? Math.max(films.a.length, films.b.length) : 0);
	// Films déjà relus, par mesure : changer d'appareil puis revenir ne relance aucune requête.
	// Volontairement hors de l'état réactif : le lire ne doit pas relancer le chargement.
	const filmCache = new Map<string, Promise<Clip[]>>();

	function clipsOf(film: SpeedFilm): Clip[] {
		const frames = film.frames.map((frame) => ({ ms: frame.ms, data: frame.data, final: false }));
		return film.final ? [...frames, { ms: frames.at(-1)?.ms ?? 0, data: film.final, final: true }] : frames;
	}

	async function fetchFilm(auditId: string): Promise<Clip[]> {
		const response = await fetch(`/app/sites/${siteId}/speed/report/${auditId}`);
		if (!response.ok) return [];
		const body = (await response.json()) as { film: SpeedFilm };
		return clipsOf(body.film);
	}

	function filmOf(auditId: string): Promise<Clip[]> {
		const known = filmCache.get(auditId);
		if (known) return known;
		const pending = fetchFilm(auditId);
		filmCache.set(auditId, pending);
		// Un échec n'est pas gardé : la prochaine demande réessaie.
		pending.catch(() => filmCache.delete(auditId));
		return pending;
	}

	// Ne dépend que de `filmKey` : les deux mesures affichées. L'état écrit ici n'y est jamais lu.
	$effect(() => {
		const key = filmKey;
		playing = false;
		frameIndex = 0;
		films = null;
		filmMissing = key === null;
		filmLoading = key !== null;
		if (key === null) return;
		const [leftId, rightId] = key.split('|');
		let cancelled = false;
		Promise.all([filmOf(leftId), filmOf(rightId)])
			.then(([first, second]) => {
				if (cancelled) return;
				filmLoading = false;
				if (first.length === 0 || second.length === 0) filmMissing = true;
				else films = { a: first, b: second };
			})
			.catch(() => {
				if (cancelled) return;
				filmLoading = false;
				filmMissing = true;
			});
		return () => {
			cancelled = true;
		};
	});

	$effect(() => {
		if (!playing) return;
		const last = frameCount - 1;
		const timer = setInterval(() => {
			if (frameIndex >= last) playing = false;
			else frameIndex += 1;
		}, FRAME_MS);
		return () => clearInterval(timer);
	});

	function togglePlay(): void {
		if (!playing && frameIndex >= frameCount - 1) frameIndex = 0;
		playing = !playing;
	}

	/** Image d'un côté à l'instant courant ; un film plus court reste sur sa dernière image. */
	function clipAt(clips: Clip[]): Clip {
		return clips[Math.min(frameIndex, clips.length - 1)];
	}
</script>

<section class="card">
	<div class="head">
		<div>
			<h2 class="card-title">{m.speed_compare_title()}</h2>
			<p class="meta">{m.speed_compare_hint()}</p>
		</div>
		<div class="devices" role="group" aria-label={m.speed_device()}>
			{#each SPEED_STRATEGIES as name (name)}
				<button type="button" class="chip" class:active={strategy === name} aria-pressed={strategy === name} onclick={() => (strategy = name)}>
					{#if name === 'mobile'}<Smartphone size={13} />{:else}<Monitor size={13} />{/if}
					{STRATEGY_LABELS[name]()}
				</button>
			{/each}
		</div>
	</div>

	{#if options.length < 2}
		<p class="state">{m.speed_compare_need_two()}</p>
	{:else}
		<form class="sides" method="GET" data-sveltekit-replacestate data-sveltekit-noscroll>
			<input type="hidden" name="compare" value="1" />
			{#each [{ name: 'a', label: m.speed_compare_a(), current: a?.key }, { name: 'b', label: m.speed_compare_b(), current: b?.key }] as side (side.name)}
				<label class="side">
					<span class="side-label side-{side.name}">{side.label}</span>
					<select name={side.name}>
						<option value="" selected={!side.current}>{m.speed_compare_choose()}</option>
						{#each GROUPS as group (group.kind)}
							{@const choices = options.filter((option) => option.kind === group.kind)}
							{#if choices.length}
								<optgroup label={group.label()}>
									{#each choices as option (option.key)}
										<option value={option.key} selected={option.key === side.current}>{option.label}</option>
									{/each}
								</optgroup>
							{/if}
						{/each}
					</select>
				</label>
			{/each}
			<button type="submit" class="submit">{m.speed_compare()}</button>
		</form>
	{/if}
</section>

{#if a && b}
	{#if same}
		<p class="notice" role="status">{m.speed_compare_same()}</p>
	{:else if !left || !right || !result}
		<p class="notice" role="status">{m.speed_compare_no_device()}</p>
	{:else}
		<section class="card">
			<ul class="lines">
				{#each result.lines as line (line.code)}
					<li class="verdict-{line.verdict}">{lineText(line)}</li>
				{/each}
			</ul>
			{#each result.warnings as warning (warning)}
				<p class="warning" role="status">{WARNINGS[warning]()}</p>
			{/each}
			<p class="meta">{m.speed_cmp_note()}</p>
		</section>

		<section class="card">
			<h2 class="card-title">{m.speed_cmp_scores_title()}</h2>
			<div class="duel">
				{#each [{ name: 'a', audit: left, key: a.key }, { name: 'b', audit: right, key: b.key }] as side (side.name)}
					<div class="duel-side">
						<p class="duel-name"><span class="side-label side-{side.name}">{side.name.toUpperCase()}</span>{labelOf(side.key)}</p>
						<p class="meta">{m.speed_cmp_measured_at({ date: formatDate(side.audit.createdAt) })}</p>
						<div class="gauges">
							{#each SPEED_CATEGORIES as category (category)}
								{@const score = side.audit.scores[category]}
								<div class="gauge-card">
									<svg class="gauge score-{level(score)}" viewBox="0 0 64 64" aria-hidden="true">
										<circle class="gauge-track" cx="32" cy="32" r="28" />
										<circle class="gauge-value" cx="32" cy="32" r="28" pathLength="100" stroke-dasharray="{score ?? 0} 100" />
									</svg>
									<span class="gauge-score score-{level(score)}">{score ?? '-'}</span>
									<span class="gauge-label">{CATEGORY_LABELS[category]()}</span>
								</div>
							{/each}
						</div>
					</div>
				{/each}
			</div>
		</section>

		{#snippet row(label: string, delta: SpeedDelta, unit: Unit)}
			<tr>
				<th scope="row">{label}</th>
				<td class="num">{formatValue(delta.a, unit)}</td>
				<td class="num">{formatValue(delta.b, unit)}</td>
				<td class="num">{formatDelta(delta, unit)}</td>
				<td>
					{#if delta.verdict !== 'unknown'}<span class="pill verdict-{delta.verdict}">{VERDICT_LABELS[delta.verdict]()}</span>{/if}
				</td>
			</tr>
		{/snippet}

		{#snippet tableHead()}
			<thead>
				<tr>
					<th scope="col">{m.speed_cmp_col_metric()}</th>
					<th scope="col" class="num">A</th>
					<th scope="col" class="num">B</th>
					<th scope="col" class="num">{m.speed_cmp_col_delta()}</th>
					<th scope="col"><span class="sr-only">{m.speed_cmp_col_verdict()}</span></th>
				</tr>
			</thead>
		{/snippet}

		<section class="card">
			<h2 class="card-title">{m.speed_cmp_metrics_title()}</h2>
			<div class="scroll">
				<table class="table">
					{@render tableHead()}
					<tbody>
						{#each METRICS as metric (metric.id)}
							{@render row(metric.label(), result.metrics[metric.id], metric.id === 'cls' ? 'cls' : 'ms')}
						{/each}
					</tbody>
				</table>
			</div>
		</section>

		<section class="card">
			<h2 class="card-title">{m.speed_cmp_weight_title()}</h2>
			<div class="scroll">
				<table class="table">
					{@render tableHead()}
					<tbody>
						{@render row(m.speed_cmp_bytes(), result.bytes, 'bytes')}
						{@render row(m.speed_cmp_requests(), result.requests, 'count')}
						{#each result.weights as weight (weight.type)}
							{@render row(TYPE_LABELS[weight.type](), weight, 'bytes')}
						{/each}
						{@render row(m.speed_cmp_third_party(), result.thirdPartyBytes, 'bytes')}
					</tbody>
				</table>
			</div>
		</section>

		<section class="card">
			<div class="head">
				<h2 class="card-title">{m.speed_cmp_film_title()}</h2>
				{#if films && frameCount > 1}
					<button type="button" class="ghost" onclick={togglePlay}>
						{#if playing}<Pause size={13} />{m.speed_film_pause()}{:else}<Play size={13} />{m.speed_film_play()}{/if}
					</button>
				{/if}
			</div>
			{#if filmLoading}
				<p class="state" role="status"><span class="spin"><Loader2 size={14} /></span></p>
			{:else if filmMissing || !films}
				<p class="state">{m.speed_cmp_film_missing()}</p>
			{:else}
				<input
					class="scrub"
					type="range"
					min="0"
					max={frameCount - 1}
					step="1"
					bind:value={frameIndex}
					oninput={() => (playing = false)}
					aria-label={m.speed_film_scrub()}
				/>
				<div class="screens">
					{#each [{ name: 'a', clip: clipAt(films.a) }, { name: 'b', clip: clipAt(films.b) }] as side (side.name)}
						<figure>
							<img src={side.clip.data} alt={side.clip.final ? m.speed_film_final_alt() : m.speed_film_frame_alt({ time: formatMs(side.clip.ms) })} />
							<figcaption>
								<span class="side-label side-{side.name}">{side.name.toUpperCase()}</span>
								{side.clip.final ? m.speed_film_final() : formatMs(side.clip.ms)}
							</figcaption>
						</figure>
					{/each}
				</div>
			{/if}
		</section>
	{/if}
{:else if options.length >= 2}
	<p class="notice" role="status">{m.speed_compare_empty()}</p>
{/if}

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
		flex-wrap: wrap;
		align-items: flex-start;
		justify-content: space-between;
		gap: 12px 24px;
	}

	.card-title {
		margin: 0;
		font-size: 15px;
		font-weight: 650;
		letter-spacing: -0.01em;
		color: var(--color-text-primary);
	}

	.meta,
	.state,
	.notice {
		margin: 6px 0 0;
		max-width: 720px;
		font-size: 13px;
		line-height: 1.55;
		color: var(--color-text-secondary);
	}

	.notice {
		margin: 0;
		padding: 14px 18px;
		border-radius: 12px;
		border: 1px solid var(--color-border);
		background: var(--color-bg-primary);
	}

	.devices {
		display: flex;
		gap: 6px;
	}

	.chip {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		min-height: 32px;
		padding: 6px 13px;
		border-radius: 999px;
		border: 1px solid var(--color-border);
		background: transparent;
		color: var(--color-text-secondary);
		font: 600 12px/1 ui-sans-serif, system-ui, sans-serif;
		cursor: pointer;
	}

	.chip.active {
		background: var(--color-primary);
		border-color: var(--color-primary);
		color: var(--color-bg-primary);
	}

	.chip:focus-visible,
	.submit:focus-visible,
	.ghost:focus-visible,
	.side select:focus-visible,
	.scrub:focus-visible {
		outline: 2px solid var(--color-border-focus);
		outline-offset: 2px;
	}

	.sides {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: 16px;
		margin-top: 18px;
	}

	.side {
		display: flex;
		flex-direction: column;
		gap: 6px;
		min-width: 0;
	}

	.submit {
		grid-column: 1 / -1;
		justify-self: start;
		min-height: 44px;
		padding: 10px 20px;
		border: none;
		border-radius: 999px;
		background: var(--color-primary);
		color: var(--color-bg-primary);
		font: 600 13px/1 ui-sans-serif, system-ui, sans-serif;
		cursor: pointer;
	}

	.submit:hover {
		opacity: 0.9;
	}

	.side select {
		min-width: 0;
		padding: 9px 12px;
		border-radius: 10px;
		border: 1px solid var(--color-border);
		background: var(--color-bg-primary);
		color: var(--color-text-primary);
		font: 500 13px/1.2 ui-sans-serif, system-ui, sans-serif;
	}

	/* A et B gardent chacun leur repère d'un bout à l'autre de l'écran, toujours doublé de sa lettre. */
	.side-label {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		font-size: 12px;
		font-weight: 650;
		color: var(--color-text-primary);
	}

	.side-label::before {
		content: '';
		width: 9px;
		height: 9px;
		border-radius: 3px;
		background: var(--color-text-muted);
	}

	.side-b::before {
		background: var(--color-primary);
	}

	.lines {
		margin: 0 0 14px;
		padding: 0;
		list-style: none;
	}

	.lines li {
		padding: 6px 0 6px 16px;
		border-left: 3px solid var(--color-border);
		margin-bottom: 8px;
		font-size: 15px;
		font-weight: 600;
		line-height: 1.4;
		color: var(--color-text-primary);
	}

	.lines li.verdict-better {
		border-left-color: var(--color-success);
	}

	.lines li.verdict-worse {
		border-left-color: var(--color-error);
	}

	.warning {
		margin: 0 0 8px;
		font-size: 13px;
		line-height: 1.5;
		color: var(--color-warning);
	}

	.duel {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: 24px;
		margin-top: 16px;
	}

	.duel-name {
		display: flex;
		align-items: center;
		gap: 10px;
		margin: 0;
		font-size: 13.5px;
		font-weight: 600;
		color: var(--color-text-primary);
		overflow-wrap: anywhere;
	}

	.gauges {
		display: grid;
		grid-template-columns: repeat(4, minmax(0, 1fr));
		gap: 8px;
		margin-top: 16px;
	}

	.gauge-card {
		position: relative;
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 6px;
	}

	.gauge {
		width: 68px;
		height: 68px;
		transform: rotate(-90deg);
	}

	.gauge-track,
	.gauge-value {
		fill: none;
		stroke-width: 5;
	}

	.gauge-track {
		stroke: var(--color-bg-secondary);
	}

	.gauge-value {
		stroke: currentColor;
		stroke-linecap: round;
	}

	.gauge-score {
		position: absolute;
		top: 22px;
		font-size: 18px;
		font-weight: 650;
		font-variant-numeric: tabular-nums;
	}

	.gauge-label {
		font-size: 11.5px;
		text-align: center;
		color: var(--color-text-secondary);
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

	.scroll {
		overflow-x: auto;
		margin-top: 12px;
	}

	.table {
		width: 100%;
		border-collapse: collapse;
		font-size: 13px;
	}

	.table thead th {
		padding: 6px 12px 6px 0;
		text-align: left;
		font-size: 12px;
		font-weight: 500;
		color: var(--color-text-secondary);
		white-space: nowrap;
	}

	.table tbody th,
	.table td {
		padding: 9px 12px 9px 0;
		border-top: 1px solid var(--color-border);
		text-align: left;
		font-weight: 400;
		color: var(--color-text-primary);
		white-space: nowrap;
	}

	.table .num {
		width: 120px;
		text-align: right;
		font-variant-numeric: tabular-nums;
	}

	.pill {
		padding: 3px 10px;
		border-radius: 999px;
		background: var(--color-bg-secondary);
		font-size: 12px;
		font-weight: 600;
		color: var(--color-text-secondary);
	}

	.pill.verdict-better {
		color: var(--color-success);
	}

	.pill.verdict-worse {
		color: var(--color-error);
	}

	.sr-only {
		position: absolute;
		width: 1px;
		height: 1px;
		overflow: hidden;
		clip-path: inset(50%);
		white-space: nowrap;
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
	}

	.ghost:hover {
		background: var(--color-bg-secondary);
	}

	.scrub {
		width: 100%;
		margin: 16px 0;
		accent-color: var(--color-primary);
	}

	.screens {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: 24px;
	}

	.screens figure {
		margin: 0;
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 10px;
	}

	.screens img {
		display: block;
		max-width: 100%;
		height: 380px;
		width: auto;
		border-radius: 12px;
		border: 1px solid var(--color-border);
		background: var(--color-bg-secondary);
	}

	.screens figcaption {
		display: flex;
		align-items: center;
		gap: 10px;
		font-size: 13px;
		font-variant-numeric: tabular-nums;
		color: var(--color-text-secondary);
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

	@media (max-width: 768px) {
		.sides,
		.duel {
			grid-template-columns: minmax(0, 1fr);
		}

		.screens img {
			height: 240px;
		}
	}

	@media (prefers-reduced-motion: reduce) {
		.spin {
			animation: none;
		}
	}
</style>
