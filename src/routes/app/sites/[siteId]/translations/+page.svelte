<!--
  LIGHTFRAME - Traductions du site : moteur, offre gratuite, avancement par contenu et par langue.
-->
<script lang="ts">
	import { onDestroy, untrack } from 'svelte';
	import { enhance } from '$app/forms';
	import { invalidateAll } from '$app/navigation';
	import { page } from '$app/state';
	import { AppTopbar } from '#lib/components/app/index.js';
	import { Languages, Loader2, RotateCcw } from '#lib/components/icons.js';
	import type { RunState } from '#lib/content-i18n/lingojet-browser.js';
	import { m } from '#lib/paraglide/messages.js';
	import { ui } from '#lib/stores/index.js';
	import type { ActionData, PageData } from './$types';

	let { data, form }: { data: PageData; form: ActionData } = $props();

	let siteId = $derived(page.params.siteId ?? '');
	let base = $derived(page.url.pathname.replace(/\/$/, ''));
	let running = $state(false);

	const initial = untrack(() => data);
	let provider = $state(initial.available ? initial.settings.provider : 'auto');

	const ENGINE_LABELS: Record<string, () => string> = {
		auto: m.tr_engine_auto,
		'lingojet-server': m.tr_engine_lingojet_server,
		'workers-ai': m.tr_engine_workers_ai,
		google: m.tr_engine_google,
		mymemory: m.tr_engine_mymemory,
		lingojet: m.tr_engine_lingojet,
		off: m.tr_engine_off
	};
	const ENGINE_HELP: Record<string, () => string> = {
		auto: m.tr_engine_auto_help,
		'workers-ai': m.tr_engine_workers_ai_help,
		google: m.tr_engine_google_help,
		mymemory: m.tr_engine_mymemory_help,
		lingojet: m.tr_engine_lingojet_help,
		off: m.tr_engine_off_help
	};
	const TYPE_LABELS: Record<string, () => string> = { site: m.tr_type_site, menu: m.tr_type_menu, page: m.tr_type_page, post: m.tr_type_post };

	function languageName(id: string): string {
		const label = new Intl.DisplayNames([id], { type: 'language' }).of(id) ?? id;
		return label.charAt(0).toLocaleUpperCase(id) + label.slice(1);
	}

	const numbers = new Intl.NumberFormat(undefined, { maximumFractionDigits: 0 });

	// Lingojet : la file est traduite ici, dans le navigateur. Le moteur n'est chargé qu'au clic.
	let browserRun = $state<RunState | null>(null);
	let browserStop: AbortController | null = null;
	let browserBusy = $derived(browserRun !== null && ['preparing', 'loading', 'translating'].includes(browserRun.phase));

	async function startBrowserRun() {
		if (browserStop) return;
		const controller = new AbortController();
		browserStop = controller;
		const idle: RunState = { phase: 'preparing', translated: 0, rejected: 0, waiting: 0, download: null, error: '' };
		browserRun = idle;
		try {
			const { loadLingojet, runBrowserQueue } = await import('#lib/content-i18n/lingojet-browser.js');
			const engine = await loadLingojet();
			await runBrowserQueue({ siteId, engine, signal: controller.signal, onState: (state) => (browserRun = state) });
		} catch (cause) {
			browserRun = { ...idle, phase: 'error', error: cause instanceof Error ? cause.message : String(cause) };
		} finally {
			browserStop = null;
		}
		// L'avancement par contenu est relu, sauf si la page est en train d'être quittée.
		if (!controller.signal.aborted || controller.signal.reason === 'button') await invalidateAll();
	}

	/** Arrêt : les Web Workers et les modèles sont libérés tout de suite, la file garde ce qui reste. */
	function stopBrowserRun(reason: 'button' | 'leave') {
		browserStop?.abort(reason);
	}

	onDestroy(() => stopBrowserRun('leave'));

	$effect(() => {
		if (!form) return;
		if ('error' in form && form.error) ui.error(form.error);
		else if (form.action === 'settings') ui.success(m.tr_settings_saved());
		else if (form.action === 'all') ui.success(m.tr_all_queued());
		else if (form.action === 'run' && 'report' in form && form.report) {
			const report = form.report;
			if (report.capped.length > 0) ui.info(m.tr_run_capped({ count: report.translated }));
			else ui.success(m.tr_run_done({ count: report.translated }));
		}
	});
</script>

<svelte:head>
	<title>{m.nav_translations()} | Lightframe</title>
</svelte:head>

<svelte:window onpagehide={() => stopBrowserRun('leave')} />

<AppTopbar title={m.nav_translations()} description={m.tr_description()} {siteId} siteSlug={data.siteSlug} monoSite={data.monoSite} />

<div class="tr-page">
	{#if !data.available}
		<article class="card"><p class="card-desc">{m.common_db_unavailable()}</p></article>
	{:else if data.languages.length === 0}
		<article class="card">
			<h2 class="card-title"><Languages size={18} /> {m.tr_none_title()}</h2>
			<p class="card-desc">{m.tr_none_text()}</p>
			<a class="btn btn-primary" href={base.replace(/\/translations$/, '/settings')}>{m.tr_none_action()}</a>
		</article>
	{:else}
		<article class="card">
			<h2 class="card-title">{m.tr_engine_title()}</h2>
			<p class="card-desc">
				{#if data.engine.id}
					{m.tr_engine_current({ engine: ENGINE_LABELS[data.engine.id]() })}
				{:else if data.engine.reason === 'no_workers_ai'}
					{m.tr_engine_no_workers_ai()}
				{:else if data.engine.reason === 'no_google_key'}
					{m.tr_engine_no_google_key()}
				{:else if data.engine.reason === 'no_engine'}
					{m.tr_engine_none()}
				{:else}
					{m.tr_engine_disabled()}
				{/if}
			</p>
			{#if data.usage}
				<div class="usage">
					<progress value={data.usage.used} max={data.usage.cap}></progress>
					<p class="hint">
						{data.usage.period === 'month'
							? m.tr_usage_month({ used: numbers.format(data.usage.used), cap: numbers.format(data.usage.cap) })
							: m.tr_usage_day({ used: numbers.format(data.usage.used), cap: numbers.format(data.usage.cap) })}
					</p>
				</div>
			{/if}
			<p class="hint">{data.engine.id === 'lingojet' ? m.tr_lingojet_hint() : m.tr_free_hint()}</p>
			{#if data.engine.id === 'lingojet'}
				<div class="usage" role="status" aria-live="polite">
					{#if browserRun?.phase === 'loading' && browserRun.download}
						<progress value={browserRun.download.percent} max="100"></progress>
						<p class="hint">{m.tr_lingojet_loading({ index: browserRun.download.index, count: browserRun.download.count, percent: browserRun.download.percent })}</p>
					{:else if browserRun?.phase === 'preparing' || browserRun?.phase === 'loading'}
						<p class="hint">{m.tr_lingojet_preparing()}</p>
					{:else if browserRun?.phase === 'translating'}
						<p class="hint">{m.tr_lingojet_translating({ count: browserRun.translated })}</p>
					{:else if browserRun?.phase === 'done'}
						<p class="hint">{m.tr_lingojet_done({ count: browserRun.translated })}</p>
					{:else if browserRun?.phase === 'stopped'}
						<p class="hint">{m.tr_lingojet_stopped({ count: browserRun.translated })}</p>
					{:else if browserRun?.phase === 'unsupported'}
						<p class="error">{m.tr_lingojet_unsupported()}</p>
					{:else if browserRun?.phase === 'error'}
						<p class="error">{m.tr_lingojet_error({ error: browserRun.error })}</p>
					{/if}
					{#if browserRun && browserRun.rejected > 0}
						<p class="hint">{m.tr_lingojet_rejected({ count: browserRun.rejected })}</p>
					{/if}
				</div>
			{/if}
			<div class="row">
				{#if data.engine.id === 'lingojet'}
					{#if browserBusy}
						<button type="button" class="btn btn-secondary" onclick={() => stopBrowserRun('button')}>
							<Loader2 size={16} class="spin" />
							{m.tr_lingojet_stop()}
						</button>
					{:else}
						<button type="button" class="btn btn-primary" onclick={startBrowserRun}>
							{m.tr_lingojet_start({ count: data.queue.waiting })}
						</button>
					{/if}
				{:else}
					<form method="POST" action="?/run" use:enhance={() => {
						running = true;
						return async ({ update }) => {
							await update({ reset: false });
							running = false;
						};
					}}>
						<button type="submit" class="btn btn-primary" disabled={running || !data.engine.id}>
							{#if running}<Loader2 size={16} class="spin" />{/if}
							{m.tr_run({ count: data.queue.waiting })}
						</button>
					</form>
				{/if}
				{#if data.canConfigure}
					<form method="POST" action="?/all" use:enhance>
						<button type="submit" class="btn btn-secondary"><RotateCcw size={16} /> {m.tr_all()}</button>
					</form>
				{/if}
			</div>
			{#each data.queue.failed as failure (failure.type + failure.id)}
				<p class="error">
					{failure.error?.startsWith('rejected:') ? m.tr_rejected({ count: Number(failure.error.slice(9)) }) : m.tr_failed({ error: failure.error ?? '' })}
				</p>
			{/each}
		</article>

		{#if data.canConfigure}
			<form class="card" method="POST" action="?/settings" use:enhance={() => async ({ update }) => update({ reset: false })}>
				<h2 class="card-title">{m.tr_settings_title()}</h2>
				<fieldset class="choices">
					<legend class="field-label">{m.tr_engine_label()}</legend>
					{#each ['auto', 'workers-ai', 'google', 'mymemory', 'lingojet', 'off'] as choice (choice)}
						<label class="choice" class:selected={provider === choice}>
							<input type="radio" name="provider" value={choice} bind:group={provider} disabled={choice === 'workers-ai' && !data.hasWorkersAi} />
							<span class="choice-title">{ENGINE_LABELS[choice]()}</span>
							<span class="choice-sample">
								{choice === 'workers-ai' && !data.hasWorkersAi ? m.tr_engine_workers_ai_missing() : ENGINE_HELP[choice]()}
							</span>
						</label>
					{/each}
				</fieldset>

				<div class="grid">
					<label class="field">
						<span class="field-label">{m.tr_google_key()}</span>
						<input
							type="password"
							name="googleKey"
							autocomplete="off"
							placeholder={data.settings.hasGoogleKey ? m.tr_google_key_kept() : ''}
						/>
						<small>{m.tr_google_key_help()}</small>
						{#if data.settings.hasGoogleKey}
							<label class="check"><input type="checkbox" name="removeGoogleKey" /> <span>{m.tr_google_key_remove()}</span></label>
						{/if}
					</label>
					<label class="field">
						<span class="field-label">{m.tr_mymemory_email()}</span>
						<input type="email" name="myMemoryEmail" value={data.settings.myMemoryEmail} autocomplete="off" />
						<small>{m.tr_mymemory_email_help()}</small>
					</label>
				</div>
				<div class="row"><button type="submit" class="btn btn-primary">{m.common_save()}</button></div>
			</form>
		{/if}

		<article class="card">
			<h2 class="card-title">{m.tr_contents_title()}</h2>
			<p class="card-desc">{m.tr_contents_text()}</p>
			<div class="table-wrap">
				<table>
					<thead>
						<tr>
							<th scope="col">{m.tr_col_content()}</th>
							{#each data.languages as lang (lang)}
								<th scope="col" lang={lang}>{languageName(lang)}</th>
							{/each}
							{#if data.canConfigure}<th scope="col">{m.tr_col_auto()}</th>{/if}
						</tr>
					</thead>
					<tbody>
						{#each data.rows as row (row.type + row.id)}
							<tr>
								<th scope="row">
									<span class="type">{TYPE_LABELS[row.type]()}</span>
									<span class="label">{row.label}</span>
									{#if row.queued}<span class="badge">{m.tr_queued()}</span>{/if}
								</th>
								{#each data.languages as lang (lang)}
									{@const p = row.progress[lang]}
									<td>
										<a href={`${base}/${row.type}/${row.id}?lang=${lang}`} class="progress-link">
											<span class={['dot', p.current === p.total ? (p.reviewed === p.total ? 'dot-done' : 'dot-review') : 'dot-missing']} aria-hidden="true"></span>
											{m.tr_progress({ current: p.current, total: p.total })}
											{#if p.current > p.reviewed}<small>{m.tr_to_review({ count: p.current - p.reviewed })}</small>{/if}
											{#if p.outdated > 0}<small class="warn">{m.tr_outdated({ count: p.outdated })}</small>{/if}
										</a>
									</td>
								{/each}
								{#if data.canConfigure}
									<td>
										{#if row.type === 'page' || row.type === 'post'}
											<form method="POST" action="?/exclude" use:enhance>
												<input type="hidden" name="owner" value={`${row.type}:${row.id}`} />
												<input type="hidden" name="excluded" value={row.excluded ? 'false' : 'true'} />
												<button type="submit" class="btn btn-secondary btn-small" aria-pressed={!row.excluded}>
													{row.excluded ? m.tr_auto_off() : m.tr_auto_on()}
												</button>
											</form>
										{/if}
									</td>
								{/if}
							</tr>
						{/each}
					</tbody>
				</table>
			</div>
		</article>
	{/if}
</div>

<style>
	.tr-page {
		display: flex;
		flex-direction: column;
		gap: 24px;
		padding: 32px;
		max-width: 1080px;
	}

	.card {
		display: flex;
		flex-direction: column;
		gap: 14px;
		background: var(--color-bg-primary);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-lg);
		padding: 28px 32px;
		box-shadow: var(--shadow-xs);
	}

	.card-title {
		display: flex;
		align-items: center;
		gap: 8px;
		margin: 0;
		font-size: 17px;
		font-weight: 600;
		color: var(--color-text-primary);
	}

	.card-desc {
		margin: 0;
		font-size: 14px;
		line-height: 1.6;
		color: var(--color-text-secondary);
	}

	.hint,
	small {
		margin: 0;
		font-size: 12.5px;
		line-height: 1.5;
		color: var(--color-text-muted);
	}

	.error {
		margin: 0;
		font-size: 13px;
		color: var(--color-error);
		overflow-wrap: anywhere;
	}

	.row {
		display: flex;
		flex-wrap: wrap;
		gap: 10px;
	}

	.usage progress {
		width: 100%;
		height: 8px;
		accent-color: var(--color-primary);
	}

	.grid {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(260px, 1fr));
		gap: 16px 20px;
	}

	.field {
		display: flex;
		flex-direction: column;
		gap: 6px;
		min-width: 0;
	}

	.field-label {
		font-size: 13px;
		font-weight: 500;
		color: var(--color-text-primary);
	}

	.field input[type='password'],
	.field input[type='email'] {
		width: 100%;
		padding: 9px 12px;
		border: 1px solid var(--color-border);
		border-radius: var(--radius-md);
		background: var(--color-bg-primary);
		color: var(--color-text-primary);
		font: inherit;
		font-size: 14px;
	}

	.check {
		display: flex;
		align-items: center;
		gap: 8px;
		font-size: 13px;
		color: var(--color-text-secondary);
	}

	.choices {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(190px, 1fr));
		gap: 8px;
		margin: 0;
		padding: 0;
		border: none;
	}

	.choices legend {
		margin-bottom: 8px;
	}

	.choice {
		display: grid;
		grid-template-columns: auto 1fr;
		gap: 2px 10px;
		padding: 12px 14px;
		border-radius: 12px;
		border: 1px solid var(--color-border);
		cursor: pointer;
	}

	.choice.selected {
		border-color: var(--color-primary);
		background: color-mix(in srgb, var(--color-primary) 5%, transparent);
	}

	.choice input {
		grid-row: span 2;
		margin-top: 2px;
		accent-color: var(--color-primary);
	}

	.choice-title {
		font-size: 13px;
		font-weight: 600;
		color: var(--color-text-primary);
	}

	.choice-sample {
		font-size: 12.5px;
		line-height: 1.45;
		color: var(--color-text-secondary);
	}

	.table-wrap {
		overflow-x: auto;
	}

	table {
		width: 100%;
		border-collapse: collapse;
		font-size: 13.5px;
	}

	th,
	td {
		padding: 10px 12px;
		border-bottom: 1px solid var(--color-border);
		text-align: left;
		vertical-align: top;
	}

	thead th {
		font-size: 12px;
		font-weight: 600;
		color: var(--color-text-secondary);
		white-space: nowrap;
	}

	tbody th {
		font-weight: 500;
		color: var(--color-text-primary);
		min-width: 200px;
	}

	.type {
		display: block;
		font-size: 11.5px;
		font-weight: 600;
		letter-spacing: 0.02em;
		color: var(--color-text-muted);
		text-transform: uppercase;
	}

	.label {
		display: block;
		overflow-wrap: anywhere;
	}

	.badge {
		display: inline-block;
		margin-top: 4px;
		padding: 1px 8px;
		border-radius: 999px;
		background: var(--color-bg-secondary);
		color: var(--color-text-secondary);
		font-size: 11.5px;
	}

	.progress-link {
		display: flex;
		flex-direction: column;
		gap: 2px;
		color: var(--color-text-primary);
		text-decoration: none;
	}

	.progress-link:hover {
		text-decoration: underline;
	}

	.dot {
		display: inline-block;
		width: 8px;
		height: 8px;
		border-radius: 999px;
	}

	.dot-done {
		background: var(--color-success);
	}

	.dot-review {
		background: var(--color-warning);
	}

	.dot-missing {
		background: var(--color-text-muted);
	}

	.warn {
		color: var(--color-warning);
	}

	.btn-small {
		min-height: 32px;
		padding: 0 12px;
		font-size: 12.5px;
	}

	:global(.spin) {
		animation: tr-spin 0.9s linear infinite;
	}

	@keyframes tr-spin {
		to {
			transform: rotate(360deg);
		}
	}

	@media (prefers-reduced-motion: reduce) {
		:global(.spin) {
			animation: none;
		}
	}

	@media (max-width: 640px) {
		.tr-page {
			padding: 16px;
		}

		.card {
			padding: 20px;
		}
	}
</style>
