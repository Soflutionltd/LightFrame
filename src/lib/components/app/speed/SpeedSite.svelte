<!--
  LIGHTFRAME - Vitesse : tableau de bord du site. En haut les compteurs et les mesures réelles des
  visiteurs, puis les notes LightFrame du site (avec la moyenne de Google quand il a mesuré) et
  deux graphiques ; en dessous, chaque page dans une ligne dépliable. « Analyser tout le site » relit les pages par petits lots et fait avancer
  une vraie barre de progression.
-->
<script lang="ts">
	import { deserialize } from '$app/forms';
	import { invalidateAll } from '$app/navigation';
	import { Gauge, Loader2, Monitor, Smartphone } from '#lib/components/icons.js';
	import { formatVital } from '#lib/components/app/statistics/format.js';
	import { VITAL_THRESHOLDS, type VitalName, type VitalSummary } from '#lib/types/analytics.js';
	import {
		SPEED_CATEGORIES,
		SPEED_HTML_CATEGORIES,
		SPEED_RULES,
		SPEED_STRATEGIES,
		type SpeedCategory,
		type SpeedFieldScores,
		type SpeedHtmlCategory,
		type SpeedHtmlScore,
		type SpeedRuleId,
		type SpeedSitePage,
		type SpeedStrategy
	} from '#lib/types/speed.js';
	import { m } from '#lib/paraglide/messages.js';
	import { formatBytes } from './format';
	import SpeedOwnScores from './SpeedOwnScores.svelte';
	import SpeedPageRow from './SpeedPageRow.svelte';

	let {
		pages,
		vitals,
		field,
		days,
		canMeasure,
		queued,
		batch
	}: {
		pages: SpeedSitePage[];
		vitals: VitalSummary[];
		/** Note Performance des vrais visiteurs du site, par appareil. */
		field: SpeedFieldScores;
		/** Période des mesures des visiteurs, en jours. */
		days: number;
		/** La clé Google est posée et le site est public : ses pages peuvent être mesurées. */
		canMeasure: boolean;
		/** Mesures Google de ce site encore en file. */
		queued: number;
		/** Pages relues par appel pendant l'analyse du site. */
		batch: number;
	} = $props();

	const STRATEGY_LABELS: Record<SpeedStrategy, () => string> = { mobile: m.stats_device_mobile, desktop: m.stats_device_desktop };

	/** Appareil dont les mesures sont affichées, comme sur PageSpeed Insights. */
	let strategy = $state<SpeedStrategy>('mobile');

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

	const VISITOR_VITALS: Array<{ name: VitalName; label: () => string }> = [
		{ name: 'lcp', label: m.vitals_lcp },
		{ name: 'inp', label: m.vitals_inp },
		{ name: 'cls', label: m.vitals_cls }
	];

	const TOP = 5;

	let measuredPages = $derived(pages.filter((page) => page.measures[strategy] !== undefined));
	let scannedPages = $derived(pages.filter((page) => page.scan !== null));
	let issues = $derived(scannedPages.reduce((sum, page) => sum + (page.issues ?? 0), 0));

	/** Moyenne de chaque note de Google sur les pages mesurées ; `null` si aucune ne la porte. */
	let averages = $derived(
		Object.fromEntries(
			SPEED_CATEGORIES.map((category) => {
				const scores = measuredPages.flatMap((page) => {
					const score = page.measures[strategy]?.scores[category];
					return typeof score === 'number' ? [score] : [];
				});
				return [category, scores.length > 0 ? Math.round(scores.reduce((sum, score) => sum + score, 0) / scores.length) : null];
			})
		) as Record<SpeedCategory, number | null>
	);

	let htmlScored = $derived(scannedPages.filter((page) => page.scan?.scores));

	/** Moyenne des notes maison des pages analysées ; les contrôles en échec restent sur chaque page. */
	let htmlAverages = $derived.by((): Record<SpeedHtmlCategory, SpeedHtmlScore> | null => {
		if (htmlScored.length === 0) return null;
		const averageOf = (category: SpeedHtmlCategory): SpeedHtmlScore => {
			const scores = htmlScored.flatMap((page) => {
				const score = page.scan?.scores?.[category].score;
				return typeof score === 'number' ? [score] : [];
			});
			const first = htmlScored[0].scan?.scores?.[category];
			return {
				score: scores.length > 0 ? Math.round(scores.reduce((sum, score) => sum + score, 0) / scores.length) : null,
				checked: first?.checked ?? 0,
				lighthouseAudits: first?.lighthouseAudits ?? 0,
				failed: []
			};
		};
		return Object.fromEntries(SPEED_HTML_CATEGORIES.map((category) => [category, averageOf(category)])) as Record<SpeedHtmlCategory, SpeedHtmlScore>;
	});

	let weighed = $derived(
		pages
			.flatMap((page) => {
				const bytes = page.measures[strategy]?.bytes;
				return typeof bytes === 'number' && bytes > 0 ? [{ path: page.path, label: page.label, bytes }] : [];
			})
			.sort((a, b) => b.bytes - a.bytes)
	);
	let averageWeight = $derived(weighed.length > 0 ? weighed.reduce((sum, page) => sum + page.bytes, 0) / weighed.length : null);

	let byRule = $derived(
		SPEED_RULES.map((rule) => ({
			rule,
			count: scannedPages.reduce((sum, page) => sum + (page.scan?.issues.find((issue) => issue.rule === rule)?.resources.length ?? 0), 0)
		}))
			.filter((entry) => entry.count > 0)
			.sort((a, b) => b.count - a.count)
			.slice(0, TOP)
	);

	function vitalLevel(name: VitalName, value: number | null): 'good' | 'average' | 'poor' | 'none' {
		if (value === null) return 'none';
		const [good, poor] = VITAL_THRESHOLDS[name];
		return value <= good ? 'good' : value <= poor ? 'average' : 'poor';
	}

	// Onglets de la vue du site, au même endroit que ceux du détail d'une page.
	type SiteTab = 'summary' | 'advice' | 'pages';
	const TABS: Array<{ id: SiteTab; label: () => string }> = [
		{ id: 'summary', label: m.speed_tab_summary },
		{ id: 'advice', label: m.speed_tab_advice },
		{ id: 'pages', label: m.speed_pages_title }
	];
	let tab = $state<SiteTab>('summary');
	let pagesWithIssues = $derived(pages.filter((page) => (page.issues ?? 0) > 0));

	let onlyIssues = $state(false);
	let visiblePages = $derived(onlyIssues ? pages.filter((page) => (page.issues ?? 0) > 0) : pages);

	// Analyse du site : les pages partent par lots, la barre avance à chaque réponse du serveur.
	let scan = $state<{ done: number; total: number; unread: number } | null>(null);
	let scanError = $state<string | null>(null);
	let scanSummary = $state<{ scanned: number; unread: number } | null>(null);
	let justScanned = $state<ReadonlySet<string>>(new Set());
	let percent = $derived(scan && scan.total > 0 ? Math.round((scan.done / scan.total) * 100) : 0);

	/** Relit un lot de pages ; `unread` compte celles que le CMS n'a pas pu lire. */
	async function scanChunk(paths: string[], first: boolean): Promise<{ unread: number; failed: boolean }> {
		const body = new FormData();
		for (const path of paths) body.append('path', path);
		if (first) body.append('prune', '1');
		const response = await fetch('?/scan', { method: 'POST', body, headers: { 'x-sveltekit-action': 'true' } });
		const result = deserialize(await response.text());
		// Une réponse sans le compte attendu (tronquée, autre action) n'est pas un succès.
		if (result.type === 'success') return typeof result.data?.unread === 'number' ? { unread: result.data.unread, failed: false } : { unread: paths.length, failed: true };
		// Lot refusé (aucune page lisible) : ses pages sont comptées illisibles, l'analyse continue.
		if (result.type === 'failure') return { unread: paths.length, failed: false };
		return { unread: paths.length, failed: true };
	}

	async function scanSite(): Promise<void> {
		const paths = pages.map((page) => page.path);
		let done = 0;
		let unread = 0;
		scan = { done, total: paths.length, unread };
		scanError = null;
		scanSummary = null;
		try {
			for (let start = 0; start < paths.length; start += batch) {
				const chunk = paths.slice(start, start + batch);
				const outcome = await scanChunk(chunk, start === 0);
				if (outcome.failed) {
					scanError = m.speed_err_scan_failed();
					break;
				}
				done = Math.min(start + batch, paths.length);
				unread += outcome.unread;
				justScanned = new Set(chunk);
				scan = { done, total: paths.length, unread };
			}
		} catch {
			scanError = m.speed_err_scan_failed();
		}
		try {
			// Les mesures de Google partent dans la foulée : la tâche planifiée les fait en arrière-plan.
			if (!scanError && canMeasure) await fetch('?/measure', { method: 'POST', body: new FormData(), headers: { 'x-sveltekit-action': 'true' } });
			await invalidateAll();
			if (!scanError) scanSummary = { scanned: done - unread, unread };
		} catch {
			scanError = m.speed_err_scan_failed();
		} finally {
			scan = null;
			justScanned = new Set();
		}
	}
</script>

<div class="tabs" role="group" aria-label={m.speed_tabs_aria()}>
	{#each TABS as entry (entry.id)}
		<button type="button" class="tab" class:active={tab === entry.id} aria-pressed={tab === entry.id} onclick={() => (tab = entry.id)}>
			{entry.label()}
		</button>
	{/each}
</div>

<section class="card">
	<div class="head">
		<div>
			<h2 class="card-title">{m.speed_site_all()}</h2>
			<p class="meta">
				{measuredPages.length > 0 ? m.speed_dash_scores_meta({ count: measuredPages.length, total: pages.length }) : m.speed_dash_no_measure()}
			</p>
		</div>
		<div class="actions">
			<div class="devices" role="group" aria-label={m.speed_device()}>
				{#each SPEED_STRATEGIES as name (name)}
					<button type="button" class="chip" class:active={strategy === name} aria-pressed={strategy === name} onclick={() => (strategy = name)}>
						{#if name === 'mobile'}<Smartphone size={13} />{:else}<Monitor size={13} />{/if}
						{STRATEGY_LABELS[name]()}
					</button>
				{/each}
			</div>
			<button type="button" class="primary" onclick={scanSite} disabled={scan !== null}>
				{#if scan}<span class="spin"><Loader2 size={15} /></span>{m.speed_site_scanning()}{:else}<Gauge size={15} />{m.speed_site_scan()}{/if}
			</button>
		</div>
	</div>

	{#if scan}
		<div class="progress">
			<div class="progress-top">
				<span class="progress-percent">{percent} %</span>
				<span class="meta">{m.speed_scan_progress({ done: scan.done, total: scan.total })}</span>
			</div>
			<div class="track" role="progressbar" aria-label={m.speed_scan_progress_aria()} aria-valuemin="0" aria-valuemax="100" aria-valuenow={percent} aria-valuetext={m.speed_scan_progress({ done: scan.done, total: scan.total })}>
				<span class="fill" style:width="{percent}%"></span>
			</div>
		</div>
	{:else if scanError}
		<p class="status" role="alert">{scanError}</p>
	{:else if scanSummary}
		<p class="status" role="status">
			{m.speed_site_done({ count: scanSummary.scanned })}
			{#if scanSummary.unread > 0}{m.speed_site_unread({ count: scanSummary.unread })}{/if}
		</p>
	{/if}
	{#if queued > 0}
		<p class="status" role="status">{m.speed_measure_queued({ count: queued })}</p>
	{/if}

	{#if tab === 'summary'}
	<ul class="tiles">
		<li>
			<span class="tile-label">{m.speed_dash_pages()}</span>
			<span class="tile-value">{scannedPages.length}<small> / {pages.length}</small></span>
		</li>
		<li>
			<span class="tile-label">{m.speed_col_issues()}</span>
			<span class="tile-value" class:warn={issues > 0}>{issues}</span>
		</li>
		<li>
			<span class="tile-label">{m.speed_dash_avg_weight()}</span>
			<span class="tile-value">{averageWeight === null ? '-' : formatBytes(averageWeight)}</span>
		</li>
		<li>
			<span class="tile-label">{m.speed_dash_heaviest()}</span>
			<span class="tile-value">{weighed[0] ? formatBytes(weighed[0].bytes) : '-'}</span>
		</li>
	</ul>

	<div class="visitors">
		<span class="tile-label">{m.speed_dash_visitors()}</span>
		<ul>
			{#each VISITOR_VITALS as vital (vital.name)}
				{@const p75 = vitals.find((entry) => entry.name === vital.name)?.p75 ?? null}
				<li>
					<span>{vital.label()}</span>
					<strong class="score-{vitalLevel(vital.name, p75)}">{p75 === null ? '-' : formatVital(vital.name, p75)}</strong>
				</li>
			{/each}
		</ul>
	</div>
	{/if}
</section>

{#if tab === 'summary'}
	<SpeedOwnScores
		field={field[strategy]}
		html={htmlAverages}
		htmlPages={{ count: htmlScored.length, total: pages.length }}
		lab={measuredPages.length > 0 ? averages : null}
		labTitle={m.speed_own_site_lab({ count: measuredPages.length, total: pages.length })}
		{days}
	/>
{/if}

{#if tab !== 'pages'}
<div class="charts" class:single={tab === 'advice'}>
	<section class="card">
		<h2 class="card-title">{m.speed_dash_issues_by_type()}</h2>
		{#if byRule.length === 0}
			<p class="meta">{m.speed_dash_no_issue()}</p>
		{:else}
			<ul class="bars">
				{#each byRule as entry (entry.rule)}
					<li>
						<span class="bar-label"><span>{RULE_TITLES[entry.rule]()}</span><strong>{entry.count}</strong></span>
						<span class="bar-track"><span class="bar-fill bar-warn" style:width="{(entry.count / byRule[0].count) * 100}%"></span></span>
					</li>
				{/each}
			</ul>
		{/if}
	</section>
	{#if tab === 'summary'}
	<section class="card">
		<h2 class="card-title">{m.speed_dash_heaviest_pages()}</h2>
		{#if weighed.length === 0}
			<p class="meta">{m.speed_dash_no_weight()}</p>
		{:else}
			<ul class="bars">
				{#each weighed.slice(0, TOP) as page (page.path)}
					<li>
						<span class="bar-label"><span>{page.label}</span><strong>{formatBytes(page.bytes)}</strong></span>
						<span class="bar-track"><span class="bar-fill" style:width="{(page.bytes / weighed[0].bytes) * 100}%"></span></span>
					</li>
				{/each}
			</ul>
		{/if}
	</section>
	{/if}
</div>
{/if}

{#if tab === 'advice'}
	<section class="card">
		<h2 class="card-title">{m.speed_pages_with_issues()}</h2>
		{#if pagesWithIssues.length === 0}
			<p class="meta">{m.speed_pages_none()}</p>
		{:else}
			<div class="rows">
				{#each pagesWithIssues as page (page.path)}
					<SpeedPageRow {page} {strategy} scanned={justScanned.has(page.path)} />
				{/each}
			</div>
		{/if}
	</section>
{/if}

{#if tab === 'pages'}
<section class="card">
	<div class="head">
		<h2 class="card-title">{m.speed_pages_title()}</h2>
		<div class="actions" role="group" aria-label={m.speed_pages_title()}>
			<button type="button" class="chip" class:active={!onlyIssues} aria-pressed={!onlyIssues} onclick={() => (onlyIssues = false)}>
				{m.speed_pages_all()}
			</button>
			<button type="button" class="chip" class:active={onlyIssues} aria-pressed={onlyIssues} onclick={() => (onlyIssues = true)}>
				{m.speed_pages_with_issues()}
			</button>
		</div>
	</div>
	{#if visiblePages.length === 0}
		<p class="meta">{m.speed_pages_none()}</p>
	{:else}
		<div class="rows">
			{#each visiblePages as page (page.path)}
				<SpeedPageRow {page} {strategy} scanned={justScanned.has(page.path)} />
			{/each}
		</div>
	{/if}
</section>
{/if}

<style>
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
	.status {
		margin: 6px 0 0;
		max-width: 720px;
		font-size: 13px;
		line-height: 1.55;
		color: var(--color-text-secondary);
	}

	.status {
		margin-top: 14px;
	}

	.actions {
		display: flex;
		flex-wrap: wrap;
		gap: 8px;
	}

	.primary {
		display: inline-flex;
		align-items: center;
		gap: 8px;
		min-height: 38px;
		padding: 9px 16px;
		border-radius: 999px;
		font: 600 13px/1 ui-sans-serif, system-ui, sans-serif;
		cursor: pointer;
		border: none;
		background: var(--color-primary);
		color: var(--color-bg-primary);
		transition: opacity 180ms ease;
	}

	.primary:hover:not(:disabled) {
		opacity: 0.9;
	}

	.primary:disabled {
		opacity: 0.55;
		cursor: default;
	}

	.primary:focus-visible,
	.chip:focus-visible {
		outline: 2px solid var(--color-border-focus);
		outline-offset: 2px;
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

	.progress {
		margin-top: 18px;
	}

	.progress-top {
		display: flex;
		align-items: baseline;
		justify-content: space-between;
		gap: 12px;
		margin-bottom: 8px;
	}

	.progress-top .meta {
		margin: 0;
	}

	.progress-percent {
		font-size: 28px;
		font-weight: 650;
		letter-spacing: -0.02em;
		font-variant-numeric: tabular-nums;
		color: var(--color-text-primary);
	}

	.track {
		height: 10px;
		border-radius: 999px;
		background: var(--color-bg-secondary);
		overflow: hidden;
	}

	.fill {
		position: relative;
		display: block;
		height: 100%;
		border-radius: 999px;
		background: var(--color-primary);
		transition: width 420ms cubic-bezier(0.22, 1, 0.36, 1);
		overflow: hidden;
	}

	/* Reflet qui parcourt la barre : l'analyse se voit même entre deux lots. */
	.fill::after {
		content: '';
		position: absolute;
		inset: 0;
		background: linear-gradient(90deg, transparent, rgba(255, 255, 255, 0.35), transparent);
		transform: translateX(-100%);
		animation: sweep 1400ms ease-in-out infinite;
	}

	@keyframes sweep {
		to {
			transform: translateX(100%);
		}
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

	.tiles {
		display: grid;
		grid-template-columns: repeat(4, minmax(0, 1fr));
		gap: 12px;
		margin: 22px 0 0;
		padding: 0;
		list-style: none;
	}

	.tiles li,
	.visitors {
		padding: 14px 16px;
		border-radius: 12px;
		background: var(--color-bg-secondary);
	}

	.tile-label {
		display: block;
		font-size: 12px;
		color: var(--color-text-secondary);
	}

	.tile-value {
		display: block;
		margin-top: 4px;
		font-size: 22px;
		font-weight: 650;
		letter-spacing: -0.02em;
		font-variant-numeric: tabular-nums;
		color: var(--color-text-primary);
	}

	.tile-value small {
		font-size: 13px;
		font-weight: 500;
		color: var(--color-text-secondary);
	}

	.tile-value.warn {
		color: var(--color-warning);
	}

	.visitors {
		margin-top: 12px;
	}

	.visitors ul {
		display: grid;
		grid-template-columns: repeat(3, minmax(0, 1fr));
		gap: 8px 24px;
		margin: 8px 0 0;
		padding: 0;
		list-style: none;
		font-size: 13px;
		color: var(--color-text-primary);
	}

	.visitors li {
		display: flex;
		align-items: baseline;
		justify-content: space-between;
		gap: 12px;
	}

	.visitors li span {
		color: var(--color-text-secondary);
	}

	.charts {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: 16px;
	}

	.charts.single {
		grid-template-columns: minmax(0, 1fr);
	}

	.bars {
		display: flex;
		flex-direction: column;
		gap: 12px;
		margin: 16px 0 0;
		padding: 0;
		list-style: none;
	}

	.bar-label {
		display: flex;
		justify-content: space-between;
		gap: 12px;
		margin-bottom: 6px;
		font-size: 13px;
		color: var(--color-text-primary);
	}

	.bar-label span {
		min-width: 0;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.bar-label strong {
		flex: none;
		font-variant-numeric: tabular-nums;
	}

	.bar-track {
		display: block;
		height: 8px;
		border-radius: 999px;
		background: var(--color-bg-secondary);
		overflow: hidden;
	}

	.bar-fill {
		display: block;
		height: 100%;
		min-width: 4px;
		border-radius: 999px;
		background: var(--color-primary);
	}

	.bar-warn {
		background: var(--color-warning);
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

	.rows {
		margin-top: 14px;
	}

	@media (max-width: 768px) {
		.tiles {
			grid-template-columns: repeat(2, minmax(0, 1fr));
		}

		.charts,
		.visitors ul {
			grid-template-columns: minmax(0, 1fr);
		}
	}

	@media (prefers-reduced-motion: reduce) {
		.spin,
		.fill::after {
			animation: none;
		}

		.fill {
			transition: none;
		}
	}
</style>
