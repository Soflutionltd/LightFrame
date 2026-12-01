<!--
  LIGHTFRAME - Vitesse : détail d'une analyse. Poids de la page par type, fichiers mis en cause
  par Google, élément LCP, cascade des requêtes et film du chargement (relu à la demande dans le
  rapport gardé).
-->
<script lang="ts">
	import { Film, Loader2, Pause, Play } from '#lib/components/icons.js';
	import {
		SPEED_RESOURCE_TYPES,
		mediaStemOf,
		type SpeedAudit,
		type SpeedDetail,
		type SpeedFilm,
		type SpeedFindingResource,
		type SpeedMediaIndex,
		type SpeedMilestone,
		type SpeedResourceType
	} from '#lib/types/speed.js';
	import { m } from '#lib/paraglide/messages.js';
	import { fileName, formatBytes, formatMs } from './format';

	let {
		audit,
		siteId,
		media,
		section
	}: {
		audit: SpeedAudit;
		siteId: string;
		media: SpeedMediaIndex;
		/** Onglet affiché : le composant reste monté d'un onglet à l'autre, le rapport relu n'est pas perdu. */
		section: 'summary' | 'advice' | 'network' | 'film' | 'history';
	} = $props();

	type LoadedReport = { detail: SpeedDetail; film: SpeedFilm; media: SpeedMediaIndex };

	const TYPE_LABELS: Record<SpeedResourceType, () => string> = {
		document: m.speed_type_document,
		stylesheet: m.speed_type_stylesheet,
		script: m.speed_type_script,
		image: m.speed_type_image,
		font: m.speed_type_font,
		media: m.speed_type_media,
		other: m.speed_type_other
	};

	const MILESTONE_LABELS: Record<SpeedMilestone['id'], () => string> = {
		ttfb: m.vitals_ttfb,
		fcp: m.vitals_fcp,
		lcp: m.vitals_lcp,
		tti: m.speed_milestone_tti,
		load: m.speed_milestone_load
	};

	let loaded = $state<LoadedReport | null>(null);
	let loading = $state(false);
	let loadError = $state<string | null>(null);

	// Une fois le rapport relu, son détail fait foi : il vient du même passage que le film, alors que
	// le passage médian a pu changer depuis le chargement de la page.
	let detail = $derived(loaded?.detail ?? audit.detail);
	let mediaIndex = $derived({ ...media, ...loaded?.media });
	let total = $derived(detail?.weights.find((weight) => weight.type === 'total') ?? null);
	let thirdParty = $derived(detail?.weights.find((weight) => weight.type === 'third-party') ?? null);
	let byType = $derived(
		SPEED_RESOURCE_TYPES.flatMap((type) => {
			const weight = detail?.weights.find((candidate) => candidate.type === type);
			return weight && weight.requests > 0 ? [{ type, requests: weight.requests, bytes: weight.bytes }] : [];
		})
	);
	let duration = $derived(Math.max(...(detail?.requests.map((request) => request.end) ?? []), 1));

	function mediaOf(url: string | null): { name: string; href: string } | null {
		const stem = url ? mediaStemOf(url) : null;
		const found = stem ? mediaIndex[stem] : undefined;
		return found ? { name: found.name, href: `/app/sites/${siteId}/media?q=${encodeURIComponent(found.name)}` } : null;
	}

	function resourceName(resource: SpeedFindingResource): string {
		return resource.url ? fileName(resource.url) : (resource.label ?? '');
	}

	function savingOf(resource: SpeedFindingResource): string | null {
		if (resource.savedMs > 0) return formatMs(resource.savedMs);
		if (resource.savedBytes > 0) return formatBytes(resource.savedBytes);
		return null;
	}

	async function loadReport(): Promise<void> {
		loading = true;
		loadError = null;
		try {
			const response = await fetch(`/app/sites/${siteId}/speed/report/${audit.id}`);
			if (response.ok) {
				loaded = (await response.json()) as LoadedReport;
			} else {
				const body = (await response.json().catch(() => null)) as { message?: string } | null;
				loadError = body?.message ?? m.speed_err_report_gone();
			}
		} catch {
			loadError = m.speed_err_offline();
		}
		loading = false;
	}

	// Une analyse faite avant que le détail soit enregistré le relit d'elle-même dans son rapport gardé :
	// aucun onglet ne reste vide en attendant un clic.
	$effect(() => {
		const wanted = !audit.detail || section === 'film';
		if (wanted && audit.hasReport && !loaded && !loading && !loadError) void loadReport();
	});

	// Lecteur du film : les images de Google défilent comme une courte vidéo, au ralenti.
	const FRAME_MS = 650;
	let frameIndex = $state(0);
	let playing = $state(false);
	let clips = $derived.by(() => {
		if (!loaded) return [];
		const frames = loaded.film.frames.map((frame) => ({ ms: frame.ms, data: frame.data, final: false }));
		if (!loaded.film.final) return frames;
		// La capture finale n'a pas d'heure dans le rapport : elle est montrée comme la fin du film.
		return [...frames, { ms: frames.at(-1)?.ms ?? 0, data: loaded.film.final, final: true }];
	});
	let clip = $derived(clips[Math.min(frameIndex, clips.length - 1)] ?? null);

	// Le composant reste monté d'un onglet à l'autre : la lecture s'arrête en quittant le film.
	$effect(() => {
		if (section !== 'film') playing = false;
	});

	$effect(() => {
		if (!playing) return;
		const last = clips.length - 1;
		const timer = setInterval(() => {
			if (frameIndex >= last) playing = false;
			else frameIndex += 1;
		}, FRAME_MS);
		return () => clearInterval(timer);
	});

	function togglePlay(): void {
		if (!playing && frameIndex >= clips.length - 1) frameIndex = 0;
		playing = !playing;
	}

	function showFrame(index: number): void {
		playing = false;
		frameIndex = index;
	}
</script>

{#if detail}
	{#if total && section === 'network'}
		<section class="card">
			<div class="card-head">
				<h2 class="card-title">{m.speed_weight_title()}</h2>
				<p class="card-meta">
					{m.speed_weight_summary({ size: formatBytes(total.bytes), count: total.requests })}
				</p>
			</div>
			{#if byType.length > 0 && total.bytes > 0}
				<div class="stack" aria-hidden="true">
					{#each byType as weight (weight.type)}
						<span class="stack-part type-{weight.type}" style:flex-grow={weight.bytes}></span>
					{/each}
				</div>
				<ul class="weights">
					{#each byType as weight (weight.type)}
						<li>
							<span class="weight-label"><span class="swatch type-{weight.type}"></span>{TYPE_LABELS[weight.type]()}</span>
							<span class="weight-value">{formatBytes(weight.bytes)}</span>
							<span class="weight-count">{m.speed_requests_count({ count: weight.requests })}</span>
						</li>
					{/each}
				</ul>
			{/if}
			{#if thirdParty && thirdParty.requests > 0}
				<p class="note">{m.speed_third_party_share({ size: formatBytes(thirdParty.bytes), count: thirdParty.requests })}</p>
			{/if}
		</section>
	{/if}

	{#if section === 'advice'}
	<section class="card">
		<div class="card-head">
			<h2 class="card-title">{m.speed_findings_title()}</h2>
			<p class="card-meta">{m.speed_findings_hint()}</p>
		</div>
		{#if detail.findings.length === 0}
			<p class="state">{m.speed_findings_none()}</p>
		{:else}
			{#each detail.findings as finding (finding.id)}
				<h3 class="finding-title">
					{finding.title}
					{#each finding.metrics ?? [] as metric (metric)}<span class="badge">{metric}</span>{/each}
				</h3>
				<div class="scroll">
					<table class="resources">
						<thead>
							<tr>
								<th scope="col">{m.speed_col_resource()}</th>
								<th scope="col" class="num">{m.speed_col_size()}</th>
								<th scope="col" class="num">{m.speed_col_saving()}</th>
							</tr>
						</thead>
						<tbody>
							{#each finding.resources as resource, index (index)}
								{@const linked = mediaOf(resource.url)}
								<tr>
									<td>
										{#if linked}
											<a class="file" href={linked.href} title={m.speed_open_media({ name: linked.name })}>{linked.name}</a>
										{:else}
											<span class="file" title={resource.url ?? undefined}>{resourceName(resource)}</span>
										{/if}
										{#if resource.label && resource.url}<span class="file-label">{resource.label}</span>{/if}
									</td>
									<td class="num">{resource.bytes > 0 ? formatBytes(resource.bytes) : '-'}</td>
									<td class="num saving">{savingOf(resource) ?? '-'}</td>
								</tr>
							{/each}
						</tbody>
					</table>
				</div>
			{/each}
		{/if}
	</section>
	{/if}

	{#if detail.lcp && section === 'summary'}
		<section class="card">
			<h2 class="card-title">{m.speed_lcp_title()}</h2>
			{#if detail.lcp.element}
				<p class="lcp-element">{detail.lcp.element}</p>
			{/if}
			{#if detail.lcp.phases.length > 0}
				<ul class="phases">
					{#each detail.lcp.phases as phase (phase.id)}
						<li>
							<span>{phase.label}</span>
							<span class="weight-value">{formatMs(phase.ms)}</span>
						</li>
					{/each}
				</ul>
			{/if}
		</section>
	{/if}

	{#if detail.requests.length > 0 && section === 'network'}
		<section class="card">
			<div class="card-head">
				<h2 class="card-title">{m.speed_waterfall_title()}</h2>
				<p class="card-meta">{m.speed_waterfall_hint({ duration: formatMs(duration) })}</p>
			</div>
			<div class="scroll">
				<table class="resources waterfall">
					<thead>
						<tr>
							<th scope="col">{m.speed_col_resource()}</th>
							<th scope="col">{m.speed_col_type()}</th>
							<th scope="col" class="num">{m.speed_col_size()}</th>
							<th scope="col" class="timing">{m.speed_col_timing()}</th>
						</tr>
					</thead>
					<tbody>
						{#each detail.requests as request, index (index)}
							{@const linked = mediaOf(request.url)}
							<tr>
								<td>
									{#if linked}
										<a class="file" href={linked.href} title={m.speed_open_media({ name: linked.name })}>{linked.name}</a>
									{:else}
										<span class="file" title={request.url}>{fileName(request.url)}</span>
									{/if}
									{#if request.thirdParty}<span class="badge">{m.speed_third_party_badge()}</span>{/if}
								</td>
								<td><span class="weight-label"><span class="swatch type-{request.type}"></span>{TYPE_LABELS[request.type]()}</span></td>
								<td class="num">{formatBytes(request.bytes)}</td>
								<td class="timing">
									<span class="track">
										<span
											class="bar type-{request.type}"
											style:left="{(request.start / duration) * 100}%"
											style:width="{Math.max(((request.end - request.start) / duration) * 100, 0.6)}%"
										></span>
									</span>
									<span class="sr-only">{m.speed_request_span({ start: formatMs(request.start), end: formatMs(request.end) })}</span>
								</td>
							</tr>
						{/each}
					</tbody>
				</table>
			</div>
		</section>
	{/if}
	{#if detail.chains && detail.chains.length > 1 && section === 'network'}
		<section class="card">
			<div class="card-head">
				<h2 class="card-title">{m.speed_chains_title()}</h2>
				<p class="card-meta">{m.speed_chains_hint()}</p>
			</div>
			<ul class="chains">
				{#each detail.chains as link, index (index)}
					<li style:padding-left="{link.depth * 18}px">
						<span class="file" title={link.url}>{fileName(link.url)}</span>
						<span class="chain-meta">{formatBytes(link.bytes)}, {formatMs(link.end)}</span>
					</li>
				{/each}
			</ul>
		</section>
	{/if}

	{#if detail.milestones && detail.milestones.length > 0 && section === 'summary'}
		<section class="card">
			<h2 class="card-title">{m.speed_milestones_title()}</h2>
			<ul class="phases">
				{#each detail.milestones as milestone (milestone.id)}
					<li>
						<span>{MILESTONE_LABELS[milestone.id]()}</span>
						<span class="weight-value">{formatMs(milestone.ms)}</span>
					</li>
				{/each}
				{#if detail.timings}
					<li>
						<span>{m.speed_timing_redirect()}</span>
						<span class="weight-value">{formatMs(detail.timings.redirectMs)}</span>
					</li>
					<li>
						<span>{m.speed_timing_server()}</span>
						<span class="weight-value">{formatMs(detail.timings.serverMs)}</span>
					</li>
				{/if}
			</ul>
		</section>
	{/if}
{:else if !audit.hasReport && section !== 'film' && section !== 'history'}
	<p class="missing" role="status">{m.speed_detail_missing()}</p>
{/if}

<!-- Si la relecture du rapport a échoué, la carte du film dit pourquoi dans chaque onglet. -->
{#if audit.hasReport && (section === 'film' || (!detail && loadError !== null && section !== 'history'))}
	<section class="card">
		<div class="card-head">
			<h2 class="card-title">{m.speed_film_title()}</h2>
			{#if !loaded}
				<button type="button" class="ghost" onclick={loadReport} disabled={loading}>
					{#if loading}
						<span class="spin"><Loader2 size={13} /></span>
					{:else}
						<Film size={13} />
					{/if}
					{detail ? m.speed_film_load() : m.speed_detail_load()}
				</button>
			{/if}
		</div>
		{#if loadError}
			<p class="state" role="alert">{loadError}</p>
		{:else if loaded}
			{#if !clip}
				<p class="state">{m.speed_film_none()}</p>
			{:else}
				<div class="player">
					<img class="screen" src={clip.data} alt={clip.final ? m.speed_film_final_alt() : m.speed_film_frame_alt({ time: formatMs(clip.ms) })} />
					<div class="player-side">
						<div class="controls">
							{#if clips.length > 1}
								<button type="button" class="ghost" onclick={togglePlay}>
									{#if playing}<Pause size={13} />{m.speed_film_pause()}{:else}<Play size={13} />{m.speed_film_play()}{/if}
								</button>
							{/if}
							<span class="time">{clip.final ? m.speed_film_final() : formatMs(clip.ms)}</span>
						</div>
						<input
							class="scrub"
							type="range"
							min="0"
							max={clips.length - 1}
							step="1"
							bind:value={frameIndex}
							oninput={() => (playing = false)}
							aria-label={m.speed_film_scrub()}
							aria-valuetext={clip.final ? m.speed_film_final() : formatMs(clip.ms)}
						/>
						{#if detail?.milestones && detail.milestones.length > 0}
							<ul class="marks">
								{#each detail.milestones as milestone (milestone.id)}
									<li>
										<span>{MILESTONE_LABELS[milestone.id]()}</span>
										<strong>{formatMs(milestone.ms)}</strong>
									</li>
								{/each}
							</ul>
							<p class="marks-note">{m.speed_film_marks_note()}</p>
						{/if}
					</div>
				</div>
				<ol class="film">
					{#each clips as frame, index (index)}
						<li>
							<button type="button" class="thumb" class:current={index === frameIndex} aria-pressed={index === frameIndex} onclick={() => showFrame(index)}>
								<img src={frame.data} alt={frame.final ? m.speed_film_final_alt() : m.speed_film_frame_alt({ time: formatMs(frame.ms) })} loading="lazy" />
							</button>
							<span>{frame.final ? m.speed_film_final() : formatMs(frame.ms)}</span>
						</li>
					{/each}
				</ol>
			{/if}
		{:else}
			<p class="state">{m.speed_film_hint()}</p>
		{/if}
	</section>
{/if}

<style>
	.card {
		padding: 24px;
		min-width: 0;
		border-radius: 16px;
		border: 1px solid var(--color-border);
		background: var(--color-bg-primary);
		/* Une teinte par type de fichier, toujours doublée de son nom. */
		--type-document: #4f6bed;
		--type-stylesheet: #9a57d6;
		--type-script: #c9821f;
		--type-image: #1f9d73;
		--type-font: #d1568a;
		--type-media: #2a9ab8;
		--type-other: #8a8f98;
	}

	:global([data-theme='dark']) .card {
		--type-document: #8ea2ff;
		--type-stylesheet: #c08cf0;
		--type-script: #e5a84a;
		--type-image: #4fd1a1;
		--type-font: #ee8ab3;
		--type-media: #5cc3de;
		--type-other: #a4a9b3;
	}

	.type-document {
		background: var(--type-document);
	}

	.type-stylesheet {
		background: var(--type-stylesheet);
	}

	.type-script {
		background: var(--type-script);
	}

	.type-image {
		background: var(--type-image);
	}

	.type-font {
		background: var(--type-font);
	}

	.type-media {
		background: var(--type-media);
	}

	.type-other {
		background: var(--type-other);
	}

	.card-head {
		display: flex;
		flex-wrap: wrap;
		align-items: baseline;
		justify-content: space-between;
		gap: 8px 12px;
		margin-bottom: 16px;
	}

	.card-title {
		margin: 0;
		font-size: 15px;
		font-weight: 650;
		letter-spacing: -0.01em;
		color: var(--color-text-primary);
	}

	.card-meta,
	.note,
	.state,
	.missing {
		margin: 0;
		font-size: 13px;
		line-height: 1.55;
		color: var(--color-text-secondary);
	}

	.note {
		margin-top: 14px;
	}

	.stack {
		display: flex;
		gap: 2px;
		height: 12px;
		border-radius: 999px;
		overflow: hidden;
	}

	.stack-part {
		min-width: 2px;
	}

	.weights,
	.phases {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(220px, 1fr));
		gap: 8px 24px;
		margin: 16px 0 0;
		padding: 0;
		list-style: none;
	}

	.weights li,
	.phases li {
		display: flex;
		align-items: baseline;
		gap: 10px;
		font-size: 13px;
		color: var(--color-text-primary);
	}

	.weight-label {
		display: inline-flex;
		align-items: center;
		gap: 8px;
		white-space: nowrap;
	}

	.weights .weight-label,
	.phases li > span:first-child {
		flex: 1;
		min-width: 0;
	}

	.weight-value {
		font-weight: 600;
		font-variant-numeric: tabular-nums;
	}

	.weight-count {
		min-width: 92px;
		text-align: right;
		font-size: 12.5px;
		color: var(--color-text-secondary);
		font-variant-numeric: tabular-nums;
	}

	.swatch {
		flex: none;
		width: 10px;
		height: 10px;
		border-radius: 3px;
	}

	.finding-title {
		margin: 20px 0 8px;
		font-size: 13.5px;
		font-weight: 600;
		color: var(--color-text-primary);
	}

	.card-head + .finding-title {
		margin-top: 0;
	}

	.scroll {
		overflow-x: auto;
	}

	.resources {
		width: 100%;
		border-collapse: collapse;
		font-size: 13px;
	}

	.resources th {
		padding: 6px 12px 6px 0;
		text-align: left;
		font-size: 12px;
		font-weight: 500;
		color: var(--color-text-secondary);
		white-space: nowrap;
	}

	.resources td {
		padding: 7px 12px 7px 0;
		border-top: 1px solid var(--color-border);
		color: var(--color-text-primary);
		vertical-align: middle;
	}

	.resources .num {
		width: 130px;
		text-align: right;
		white-space: nowrap;
		font-variant-numeric: tabular-nums;
	}

	.resources th:last-child,
	.resources td:last-child {
		padding-right: 0;
	}

	.saving {
		font-weight: 600;
		color: var(--color-warning);
	}

	.file {
		display: inline-block;
		max-width: min(46ch, 60vw);
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		vertical-align: bottom;
		color: var(--color-text-primary);
	}

	a.file {
		text-decoration: underline;
		text-underline-offset: 3px;
	}

	a.file:focus-visible,
	.ghost:focus-visible {
		outline: 2px solid var(--color-border-focus);
		outline-offset: 2px;
	}

	.file-label {
		display: block;
		max-width: min(46ch, 60vw);
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		font-size: 12px;
		color: var(--color-text-secondary);
	}

	.badge {
		margin-left: 6px;
		padding: 1px 7px;
		border-radius: 999px;
		border: 1px solid var(--color-border);
		font-size: 11px;
		color: var(--color-text-secondary);
	}

	.waterfall .timing {
		width: 42%;
		min-width: 200px;
	}

	.track {
		position: relative;
		display: block;
		height: 10px;
		border-radius: 999px;
		background: var(--color-bg-secondary);
	}

	.bar {
		position: absolute;
		top: 0;
		bottom: 0;
		min-width: 3px;
		border-radius: 999px;
	}

	.sr-only {
		position: absolute;
		width: 1px;
		height: 1px;
		overflow: hidden;
		clip-path: inset(50%);
		white-space: nowrap;
	}

	.chains {
		margin: 0;
		padding: 0;
		list-style: none;
	}

	.chains li {
		display: flex;
		align-items: baseline;
		justify-content: space-between;
		gap: 12px;
		padding-top: 6px;
		padding-bottom: 6px;
		border-top: 1px solid var(--color-border);
		font-size: 13px;
	}

	.chain-meta {
		flex: none;
		color: var(--color-text-secondary);
		font-variant-numeric: tabular-nums;
	}

	.lcp-element {
		margin: 12px 0 0;
		font-size: 13.5px;
		font-weight: 600;
		color: var(--color-text-primary);
		overflow-wrap: anywhere;
	}

	.film {
		display: flex;
		gap: 12px;
		margin: 0;
		padding: 0 0 4px;
		list-style: none;
		overflow-x: auto;
	}

	.film li {
		flex: none;
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 6px;
		font-size: 12px;
		color: var(--color-text-secondary);
		font-variant-numeric: tabular-nums;
	}

	.film img {
		display: block;
		height: 96px;
		width: auto;
		border-radius: 6px;
		background: var(--color-bg-secondary);
	}

	.thumb {
		display: block;
		padding: 2px;
		border: 2px solid transparent;
		border-radius: 10px;
		background: transparent;
		cursor: pointer;
	}

	.thumb.current {
		border-color: var(--color-primary);
	}

	.thumb:focus-visible,
	.scrub:focus-visible {
		outline: 2px solid var(--color-border-focus);
		outline-offset: 2px;
	}

	.player {
		display: flex;
		flex-wrap: wrap;
		align-items: flex-start;
		gap: 24px;
		margin-bottom: 20px;
	}

	.screen {
		display: block;
		height: 420px;
		max-width: 100%;
		width: auto;
		border-radius: 12px;
		border: 1px solid var(--color-border);
		background: var(--color-bg-secondary);
	}

	.player-side {
		flex: 1 1 260px;
		min-width: 0;
	}

	.controls {
		display: flex;
		align-items: center;
		gap: 14px;
	}

	.time {
		font-size: 24px;
		font-weight: 650;
		letter-spacing: -0.02em;
		font-variant-numeric: tabular-nums;
		color: var(--color-text-primary);
	}

	.scrub {
		width: 100%;
		margin: 16px 0;
		accent-color: var(--color-primary);
	}

	.marks {
		margin: 0;
		padding: 0;
		list-style: none;
	}

	.marks li {
		display: flex;
		justify-content: space-between;
		gap: 12px;
		padding: 7px 0;
		border-top: 1px solid var(--color-border);
		font-size: 13px;
		color: var(--color-text-primary);
	}

	.marks li span {
		color: var(--color-text-secondary);
	}

	.marks-note {
		margin: 10px 0 0;
		font-size: 12px;
		line-height: 1.5;
		color: var(--color-text-secondary);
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
		.weight-count {
			min-width: 0;
		}

		.screen {
			height: 320px;
		}
	}

	@media (prefers-reduced-motion: reduce) {
		.spin {
			animation: none;
		}
	}
</style>
