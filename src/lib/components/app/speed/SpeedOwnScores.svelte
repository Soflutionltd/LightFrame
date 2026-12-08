<!--
  LIGHTFRAME - Vitesse : les 4 notes sur 100 calculées par LightFrame, sans service tiers.
  Performance : vrais visiteurs de l'appareil choisi. Accessibilité, Bonnes pratiques et SEO :
  contrôles du HTML de la page (ou moyenne des pages pour le site). Sous chaque note, sa source ;
  quand Google a mesuré en labo, ses notes à côté, avec l'écart et ce qu'il veut dire.
-->
<script lang="ts">
	import { formatVital } from '#lib/components/app/statistics/format.js';
	import {
		SPEED_CATEGORIES,
		SPEED_FIELD_METRICS,
		SPEED_HTML_CATEGORIES,
		type SpeedCategory,
		type SpeedCheckId,
		type SpeedFieldMetric,
		type SpeedFieldScore,
		type SpeedHtmlCategory,
		type SpeedHtmlScore
	} from '#lib/types/speed.js';
	import { m } from '#lib/paraglide/messages.js';
	import { level } from './format';

	let {
		field,
		fieldSite = null,
		html,
		htmlPages = null,
		lab = null,
		labTitle = '',
		days
	}: {
		/** Note Performance des visiteurs de la page (ou du site), pour l'appareil affiché. */
		field: SpeedFieldScore;
		/** Note du site, reprise quand la page a trop peu de visites ; `null` sur la vue du site. */
		fieldSite?: SpeedFieldScore | null;
		/** Notes des contrôles du HTML ; `null` si la page n'a pas encore été analysée. */
		html: Record<SpeedHtmlCategory, SpeedHtmlScore> | null;
		/** Vue du site : pages analysées qui portent ces notes, sur le total. */
		htmlPages?: { count: number; total: number } | null;
		/** Notes de la dernière mesure de labo de Google pour cet appareil, s'il y en a une. */
		lab?: Record<SpeedCategory, number | null> | null;
		/** Titre de la comparaison avec Google : appareil mesuré, ou pages couvertes par la moyenne. */
		labTitle?: string;
		days: number;
	} = $props();

	const CATEGORY_LABELS: Record<SpeedCategory, () => string> = {
		performance: m.speed_cat_performance,
		accessibility: m.speed_cat_accessibility,
		'best-practices': m.speed_cat_best_practices,
		seo: m.speed_cat_seo
	};

	const METRIC_LABELS: Record<SpeedFieldMetric, () => string> = {
		fcp: m.vitals_fcp,
		lcp: m.vitals_lcp,
		cls: m.vitals_cls,
		inp: m.vitals_inp
	};

	const CHECK_TITLES: Record<SpeedCheckId, () => string> = {
		accesskeys: m.speed_check_accesskeys,
		'aria-hidden-body': m.speed_check_aria_hidden_body,
		'aria-roles': m.speed_check_aria_roles,
		'button-name': m.speed_check_button_name,
		bypass: m.speed_check_bypass,
		'definition-list': m.speed_check_definition_list,
		dlitem: m.speed_check_dlitem,
		'document-title': m.speed_check_document_title,
		'duplicate-id-aria': m.speed_check_duplicate_id_aria,
		'frame-title': m.speed_check_frame_title,
		'heading-order': m.speed_check_heading_order,
		'html-has-lang': m.speed_check_html_has_lang,
		'html-lang-valid': m.speed_check_html_lang_valid,
		'html-xml-lang-mismatch': m.speed_check_html_xml_lang_mismatch,
		'image-alt': m.speed_check_image_alt,
		'input-button-name': m.speed_check_input_button_name,
		'input-image-alt': m.speed_check_input_image_alt,
		label: m.speed_check_label,
		'landmark-one-main': m.speed_check_landmark_one_main,
		'link-name': m.speed_check_link_name,
		list: m.speed_check_list,
		listitem: m.speed_check_listitem,
		'meta-refresh': m.speed_check_meta_refresh,
		'meta-viewport': m.speed_check_meta_viewport,
		'object-alt': m.speed_check_object_alt,
		'select-name': m.speed_check_select_name,
		'skip-link': m.speed_check_skip_link,
		tabindex: m.speed_check_tabindex,
		'valid-lang': m.speed_check_valid_lang,
		'video-caption': m.speed_check_video_caption,
		'is-on-https': m.speed_check_is_on_https,
		'redirects-http': m.speed_check_redirects_http,
		doctype: m.speed_check_doctype,
		charset: m.speed_check_charset,
		'paste-preventing-inputs': m.speed_check_paste_preventing_inputs,
		'is-crawlable': m.speed_check_is_crawlable,
		'meta-description': m.speed_check_meta_description,
		'http-status-code': m.speed_check_http_status_code,
		'link-text': m.speed_check_link_text,
		'crawlable-anchors': m.speed_check_crawlable_anchors,
		'robots-txt': m.speed_check_robots_txt,
		hreflang: m.speed_check_hreflang,
		canonical: m.speed_check_canonical
	};

	/** Ce que la catégorie ne peut pas vérifier sans navigateur, dit sous sa note. */
	const LIMITS: Partial<Record<SpeedHtmlCategory, () => string>> = {
		accessibility: m.speed_own_a11y_limit,
		'best-practices': m.speed_own_bp_limit
	};

	/** La page a trop peu de visites : la note du site la remplace, en le disant. */
	let usesSite = $derived(field.score === null && fieldSite !== null && fieldSite.score !== null);
	let shown = $derived(usesSite && fieldSite ? fieldSite : field);

	let scores = $derived(
		Object.fromEntries(
			SPEED_CATEGORIES.map((category) => [category, category === 'performance' ? shown.score : (html?.[category as SpeedHtmlCategory].score ?? null)])
		) as Record<SpeedCategory, number | null>
	);

	let hasLab = $derived(lab !== null && SPEED_CATEGORIES.some((category) => lab?.[category] !== null));
	let failed = $derived(
		SPEED_HTML_CATEGORIES.flatMap((category) => (html?.[category].failed ?? []).map((id) => ({ category, id }))).filter(
			// Un contrôle commun à deux catégories n'est listé qu'une fois.
			(entry, index, all) => all.findIndex((other) => other.id === entry.id) === index
		)
	);

	function perfSource(): string {
		if (usesSite && fieldSite) return m.speed_own_perf_site({ count: field.samples, required: field.required });
		if (shown.score === null) return m.speed_own_perf_waiting({ count: shown.samples, required: shown.required });
		return m.speed_own_perf_source({ days, count: shown.samples });
	}

	function htmlSource(category: SpeedHtmlCategory): string {
		const score = html?.[category];
		if (!score) return m.speed_own_html_never();
		if (htmlPages) return m.speed_own_html_pages({ count: htmlPages.count, total: htmlPages.total });
		return m.speed_own_html_source({ checked: score.checked, total: score.lighthouseAudits });
	}

	function gap(category: SpeedCategory): string | null {
		const own = scores[category];
		const google = lab?.[category] ?? null;
		if (own === null || google === null) return null;
		const delta = own - google;
		return delta === 0 ? '=' : `${delta > 0 ? '+' : '−'}${Math.abs(delta)}`;
	}
</script>

<section class="card" aria-labelledby="own-scores-title">
	<h2 class="card-title" id="own-scores-title">{m.speed_own_title()}</h2>
	<p class="meta">{m.speed_own_note()}</p>

	<div class="scores">
		{#each SPEED_CATEGORIES as category (category)}
			{@const score = scores[category]}
			<div class="score-card">
				<svg class="gauge score-{level(score)}" viewBox="0 0 64 64" aria-hidden="true">
					<circle class="gauge-track" cx="32" cy="32" r="28" />
					<circle class="gauge-value" cx="32" cy="32" r="28" pathLength="100" stroke-dasharray="{score ?? 0} 100" />
				</svg>
				<span class="score-value score-{level(score)}">{score ?? '-'}</span>
				<span class="score-label">{CATEGORY_LABELS[category]()}</span>
				<span class="source">{category === 'performance' ? perfSource() : htmlSource(category as SpeedHtmlCategory)}</span>
				{#if category !== 'performance' && html && LIMITS[category as SpeedHtmlCategory]}
					<span class="source">{LIMITS[category as SpeedHtmlCategory]?.()}</span>
				{/if}
			</div>
		{/each}
	</div>

	<ul class="metrics">
		{#each SPEED_FIELD_METRICS as metric (metric)}
			{@const value = shown.metrics[metric]}
			<li class="metric">
				<span class="metric-label"><span class="dot dot-{level(value?.score ?? null)}"></span>{METRIC_LABELS[metric]()}</span>
				<span class="metric-value">{value ? formatVital(metric, value.p75) : '-'}</span>
			</li>
		{/each}
		<li class="metric">
			<span class="metric-label"><span class="dot dot-none"></span>{m.vitals_ttfb()}</span>
			<span class="metric-value">{shown.ttfb === null ? '-' : formatVital('ttfb', shown.ttfb)}</span>
		</li>
	</ul>
	<p class="meta">{m.speed_own_perf_method()}</p>
	{#if shown.missing.length > 0 && shown.score !== null}
		<p class="meta">{m.speed_own_perf_missing({ metrics: shown.missing.map((metric) => METRIC_LABELS[metric]()).join(', ') })}</p>
	{/if}

	{#if failed.length > 0}
		<h3 class="subtitle">{m.speed_own_failed_title()}</h3>
		<ul class="failed">
			{#each failed as entry (entry.id)}
				<li><span>{CHECK_TITLES[entry.id]()}</span><span class="tag">{CATEGORY_LABELS[entry.category]()}</span></li>
			{/each}
		</ul>
	{/if}

	{#if lab && hasLab}
		<h3 class="subtitle">{labTitle}</h3>
		<table class="lab">
			<thead>
				<tr>
					<th scope="col"><span class="sr-only">{m.speed_own_lab_category()}</span></th>
					<th scope="col">{m.speed_own_lab_ours()}</th>
					<th scope="col">{m.speed_own_lab_google()}</th>
					<th scope="col">{m.speed_own_lab_gap()}</th>
				</tr>
			</thead>
			<tbody>
				{#each SPEED_CATEGORIES as category (category)}
					<tr>
						<th scope="row">{CATEGORY_LABELS[category]()}</th>
						<td class="score-{level(scores[category])}">{scores[category] ?? '-'}</td>
						<td class="score-{level(lab[category])}">{lab[category] ?? '-'}</td>
						<td>{gap(category) ?? '-'}</td>
					</tr>
				{/each}
			</tbody>
		</table>
		<p class="meta">{m.speed_own_lab_explain()}</p>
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

	.card-title {
		margin: 0;
		font-size: 15px;
		font-weight: 650;
		letter-spacing: -0.01em;
		color: var(--color-text-primary);
	}

	.meta {
		margin: 6px 0 0;
		font-size: 12.5px;
		line-height: 1.5;
		color: var(--color-text-secondary);
	}

	.scores {
		display: grid;
		grid-template-columns: repeat(4, minmax(0, 1fr));
		gap: 12px;
		margin-top: 16px;
	}

	.score-card {
		position: relative;
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 8px;
		padding: 20px 14px;
		border-radius: var(--radius-xl);
		border: 1px solid var(--glass-border);
		background: var(--glass-bg);
		box-shadow: inset 0 1px 0 var(--glass-highlight);
		text-align: center;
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
		font-weight: 600;
		color: var(--color-text-primary);
	}

	.source {
		font-size: 11.5px;
		line-height: 1.4;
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

	.metrics {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(150px, 1fr));
		gap: 10px;
		margin: 16px 0 0;
		padding: 0;
		list-style: none;
	}

	.metric {
		display: flex;
		flex-direction: column;
		gap: 4px;
		padding: 10px 12px;
		border-radius: 10px;
		background: var(--color-bg-secondary);
	}

	.metric-label {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		font-size: 12px;
		color: var(--color-text-secondary);
	}

	.metric-value {
		font-size: 16px;
		font-weight: 650;
		font-variant-numeric: tabular-nums;
		color: var(--color-text-primary);
	}

	.dot {
		display: inline-block;
		flex: none;
		width: 8px;
		height: 8px;
		border-radius: 50%;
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

	.dot-none {
		background: var(--color-border);
	}

	.subtitle {
		margin: 20px 0 8px;
		font-size: 13px;
		font-weight: 650;
		color: var(--color-text-primary);
	}

	.failed {
		display: flex;
		flex-direction: column;
		gap: 6px;
		margin: 0;
		padding: 0;
		list-style: none;
	}

	.failed li {
		display: flex;
		align-items: baseline;
		justify-content: space-between;
		gap: 12px;
		font-size: 13px;
		color: var(--color-text-primary);
	}

	.tag {
		flex: none;
		font-size: 11.5px;
		color: var(--color-text-secondary);
	}

	.lab {
		width: 100%;
		border-collapse: collapse;
		font-size: 13px;
		font-variant-numeric: tabular-nums;
	}

	.lab th,
	.lab td {
		padding: 7px 8px;
		border-top: 1px solid var(--color-border);
		text-align: right;
	}

	.lab th[scope='row'],
	.lab thead th:first-child {
		text-align: left;
		font-weight: 500;
		color: var(--color-text-secondary);
	}

	.lab thead th {
		border-top: none;
		font-size: 12px;
		font-weight: 600;
		color: var(--color-text-secondary);
	}

	.lab td {
		font-weight: 650;
	}

	.sr-only {
		position: absolute;
		width: 1px;
		height: 1px;
		overflow: hidden;
		clip: rect(0 0 0 0);
		white-space: nowrap;
	}

	@media (max-width: 720px) {
		.scores {
			grid-template-columns: repeat(2, minmax(0, 1fr));
		}
	}
</style>
