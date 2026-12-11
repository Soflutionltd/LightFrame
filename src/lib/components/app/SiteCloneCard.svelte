<!--
  LIGHTFRAME — Clonage automatisé d'un site web existant.
  Étape 1 : connecter son IA (OpenRouter 1 clic, Anthropic, OpenAI, Gemini ou IA locale).
  Étape 2 : saisir l'URL et cliquer sur « Cloner ».
  Étape 3 : barre de chargement en direct page par page tant que l'utilisateur reste en ligne sur la page.
-->
<script lang="ts">
	import AiConnectionPanel from '#lib/components/ai/AiConnectionPanel.svelte';
	import {
		AlertCircle,
		Check,
		ExternalLink,
		Globe,
		Loader2,
		Sparkles,
		TriangleAlert,
		X
	} from '#lib/components/icons.js';
	import {
		DEFAULT_LOCAL_AI_CONFIG,
		loadLocalAiConfig,
		runLocalJsonCompletion,
		type LocalAiConfig
	} from '#lib/ai/local-config.js';
	import { isAiKeyProvider, modelDisplayLabel, type AiChatProvider } from '#lib/ai/models.js';
	import type { SiteAiSettings } from '#lib/server/ai-chat/settings.js';
	import type { ScannedClonePage, ScannedSourceSite } from '#lib/server/site-clone.js';
	import type { PageOutline } from '#lib/server/site-reader.js';
	import { ui } from '#lib/stores/ui.svelte.js';
	import { m } from '#lib/paraglide/messages.js';

	let {
		siteId,
		writable = true,
		initialAiSettings = null
	}: {
		siteId: string;
		writable?: boolean;
		initialAiSettings?: SiteAiSettings | null;
	} = $props();

	type PageStatus = 'pending' | 'running' | 'done' | 'skipped' | 'error';

	interface ClonePageProgress {
		url: string;
		path: string;
		slug: string;
		isHomepage: boolean;
		status: PageStatus;
		title: string;
		pageId?: string;
		blocksCount?: number;
		imagesImported?: number;
		message?: string;
	}

	let aiSettings = $state<SiteAiSettings | null>(null);
	let localAi = $state<LocalAiConfig>({ ...DEFAULT_LOCAL_AI_CONFIG });
	let showAiPanel = $state(false);

	let sourceUrl = $state('');
	let maxPages = $state(20);
	let includeLookAndMenus = $state(true);

	let phase = $state<'idle' | 'running' | 'done' | 'stopped'>('idle');
	let currentStep = $state('');
	let progressPct = $state(0);
	let isOnline = $state(true);
	let fatalError = $state('');

	let pageItems = $state<ClonePageProgress[]>([]);
	let summary = $state({
		pagesDone: 0,
		imagesImported: 0,
		stylesApplied: false,
		menusSaved: 0,
		errors: 0,
		homePageId: ''
	});

	let abortController: AbortController | null = null;

	const PROVIDER_LABELS: Record<AiChatProvider, () => string> = {
		openrouter: m.aichat_set_provider_openrouter,
		anthropic: m.aichat_set_provider_anthropic,
		openai: m.aichat_set_provider_openai,
		gemini: m.aichat_set_provider_gemini,
		'workers-ai': m.aichat_set_provider_workers
	};

	$effect(() => {
		aiSettings = initialAiSettings;
	});

	$effect(() => {
		if (!siteId) return;
		localAi = loadLocalAiConfig(siteId);
	});

	$effect(() => {
		if (typeof window === 'undefined') return;
		isOnline = navigator.onLine;
		const onOnline = () => {
			isOnline = true;
		};
		const onOffline = () => {
			isOnline = false;
		};
		window.addEventListener('online', onOnline);
		window.addEventListener('offline', onOffline);
		return () => {
			window.removeEventListener('online', onOnline);
			window.removeEventListener('offline', onOffline);
		};
	});

	$effect(() => {
		if (typeof window === 'undefined' || phase !== 'running') return;
		const onBeforeUnload = (event: BeforeUnloadEvent) => {
			event.preventDefault();
			event.returnValue = '';
		};
		window.addEventListener('beforeunload', onBeforeUnload);
		return () => window.removeEventListener('beforeunload', onBeforeUnload);
	});

	let isLocalConnected = $derived(localAi.enabled && Boolean(localAi.model.trim()));
	let isCloudConnected = $derived(
		Boolean(aiSettings && isAiKeyProvider(aiSettings.provider) && aiSettings.keys[aiSettings.provider].hasKey)
	);
	let isAiReady = $derived(isLocalConnected || isCloudConnected);

	let activeAiSummary = $derived.by(() => {
		if (isLocalConnected) {
			const label = localAi.serverLabel || m.aichat_set_provider_local();
			return `${label} · ${localAi.model}`;
		}
		if (aiSettings && isAiKeyProvider(aiSettings.provider) && aiSettings.keys[aiSettings.provider].hasKey) {
			return `${PROVIDER_LABELS[aiSettings.provider]()} · ${modelDisplayLabel(aiSettings.provider, aiSettings.model)}`;
		}
		return m.clone_ai_not_connected();
	});

	let canStart = $derived(
		writable && isAiReady && isOnline && sourceUrl.trim().length > 0 && phase !== 'running'
	);

	async function postClone<T>(payload: Record<string, unknown>, signal: AbortSignal): Promise<T> {
		const res = await fetch(`/api/sites/${encodeURIComponent(siteId)}/clone`, {
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify(payload),
			signal
		});
		const body = (await res.json().catch(() => null)) as ({ message?: string } & T) | null;
		if (!res.ok) {
			throw new Error(body?.message || m.clone_err_generic());
		}
		return body as T;
	}

	function stopClone() {
		abortController?.abort();
	}

	async function startClone() {
		if (!canStart) return;
		fatalError = '';
		phase = 'running';
		progressPct = 4;
		currentStep = m.clone_step_scan();
		pageItems = [];
		summary = {
			pagesDone: 0,
			imagesImported: 0,
			stylesApplied: false,
			menusSaved: 0,
			errors: 0,
			homePageId: ''
		};

		const controller = new AbortController();
		abortController = controller;
		const { signal } = controller;

		try {
			const scanned = await postClone<ScannedSourceSite>(
				{ action: 'scan', url: sourceUrl.trim(), maxPages },
				signal
			);

			if (!scanned.pages || scanned.pages.length === 0) {
				throw new Error(m.clone_err_no_pages());
			}

			pageItems = scanned.pages.map((entry: ScannedClonePage) => ({
				url: entry.url,
				path: entry.path,
				slug: entry.slug,
				isHomepage: entry.isHomepage,
				status: 'pending',
				title: entry.isHomepage ? scanned.title || '/' : entry.path
			}));

			const totalUnits = scanned.pages.length + (includeLookAndMenus ? 2 : 0);
			let completedUnits = 0;
			const updateProgress = () => {
				progressPct = Math.min(99, Math.max(8, Math.round((completedUnits / Math.max(1, totalUnits)) * 100)));
			};
			updateProgress();

			if (includeLookAndMenus) {
				currentStep = m.clone_step_look();
				try {
					const lookRes = await postClone<{ updated: boolean }>(
						{ action: 'apply-look', look: scanned.look },
						signal
					);
					summary.stylesApplied = lookRes.updated;
				} catch {
					// On continue le clonage des pages même si le CSS source était vide.
				}
				completedUnits += 1;
				updateProgress();
			}

			const slugByPath: Record<string, string> = {};

			for (let index = 0; index < scanned.pages.length; index += 1) {
				if (signal.aborted) break;
				const target = scanned.pages[index];
				pageItems[index] = { ...pageItems[index], status: 'running' };
				currentStep = m.clone_step_page({
					current: String(index + 1),
					total: String(scanned.pages.length),
					path: target.path
				});

				try {
					if (isLocalConnected) {
						const prepared = await postClone<{
							skipped: boolean;
							empty: boolean;
							reason?: string;
							outline?: PageOutline;
							imageMap?: Record<string, string>;
							imagesImported?: number;
							systemPrompt?: string;
							userPrompt?: string;
						}>(
							{
								action: 'prepare-page',
								url: target.url,
								isHomepage: target.isHomepage,
								siteTitle: scanned.title
							},
							signal
						);

						if (prepared.skipped || !prepared.outline) {
							pageItems[index] = {
								...pageItems[index],
								status: 'skipped',
								message: prepared.reason || m.clone_err_empty_page()
							};
						} else {
							const completion = await runLocalJsonCompletion({
								config: localAi,
								systemPrompt: prepared.systemPrompt ?? '',
								userPrompt: prepared.userPrompt ?? '',
								signal
							});
							const saved = await postClone<{
								pageId: string;
								slug: string;
								title: string;
								blocksCount: number;
							}>(
								{
									action: 'save-page',
									url: target.url,
									slug: target.slug,
									isHomepage: target.isHomepage,
									outline: prepared.outline,
									imageMap: prepared.imageMap ?? {},
									rawAiText: completion.rawText
								},
								signal
							);

							const cleanPath = target.path.replace(/\/$/, '') || '/';
							slugByPath[cleanPath] = saved.slug;
							summary.pagesDone += 1;
							summary.imagesImported += prepared.imagesImported ?? 0;
							if (target.isHomepage) summary.homePageId = saved.pageId;
							pageItems[index] = {
								...pageItems[index],
								status: 'done',
								title: saved.title,
								pageId: saved.pageId,
								slug: saved.slug,
								blocksCount: saved.blocksCount,
								imagesImported: prepared.imagesImported ?? 0
							};
						}
					} else {
						const cloned = await postClone<{
							skipped: boolean;
							empty: boolean;
							reason?: string;
							pageId?: string;
							slug?: string;
							title?: string;
							blocksCount?: number;
							imagesImported?: number;
						}>(
							{
								action: 'clone-page',
								url: target.url,
								slug: target.slug,
								isHomepage: target.isHomepage,
								siteTitle: scanned.title
							},
							signal
						);

						if (cloned.skipped || !cloned.pageId) {
							pageItems[index] = {
								...pageItems[index],
								status: 'skipped',
								message: cloned.reason || m.clone_err_empty_page()
							};
						} else {
							const cleanPath = target.path.replace(/\/$/, '') || '/';
							slugByPath[cleanPath] = cloned.slug ?? target.slug;
							summary.pagesDone += 1;
							summary.imagesImported += cloned.imagesImported ?? 0;
							if (target.isHomepage) summary.homePageId = cloned.pageId;
							pageItems[index] = {
								...pageItems[index],
								status: 'done',
								title: cloned.title || pageItems[index].title,
								pageId: cloned.pageId,
								slug: cloned.slug ?? target.slug,
								blocksCount: cloned.blocksCount ?? 0,
								imagesImported: cloned.imagesImported ?? 0
							};
						}
					}
				} catch (err) {
					if (signal.aborted) break;
					summary.errors += 1;
					pageItems[index] = {
						...pageItems[index],
						status: 'error',
						message: err instanceof Error ? err.message : m.clone_err_page_failed()
					};
				}

				completedUnits += 1;
				updateProgress();
			}

			if (!signal.aborted && includeLookAndMenus && (scanned.menu.length > 0 || scanned.footerLinks.length > 0)) {
				currentStep = m.clone_step_menus();
				try {
					const menuRes = await postClone<{ savedMenus: string[] }>(
						{
							action: 'apply-menus',
							homeUrl: scanned.homeUrl,
							menu: scanned.menu,
							footerLinks: scanned.footerLinks,
							slugByPath
						},
						signal
					);
					summary.menusSaved = menuRes.savedMenus.length;
				} catch {
					// Non bloquant : les pages clonées restent enregistrées.
				}
				completedUnits += 1;
			}

			progressPct = signal.aborted ? progressPct : 100;
			phase = signal.aborted ? 'stopped' : 'done';
			currentStep = signal.aborted ? m.clone_status_stopped() : m.clone_status_done();
			if (!signal.aborted && summary.pagesDone > 0) {
				ui.success(m.clone_toast_done({ count: String(summary.pagesDone) }));
			}
		} catch (err) {
			if (signal.aborted) {
				phase = 'stopped';
				currentStep = m.clone_status_stopped();
			} else {
				fatalError = err instanceof Error ? err.message : m.clone_err_generic();
				phase = 'idle';
				progressPct = 0;
			}
		} finally {
			abortController = null;
		}
	}
</script>

<section class="clone-card">
	<div class="clone-head">
		<div class="clone-head-title">
			<span class="clone-icon"><Globe size={18} /></span>
			<div>
				<h2>{m.clone_title()}</h2>
				<p class="clone-sub">{m.clone_subtitle()}</p>
			</div>
		</div>
	</div>

	<!-- Étape 1 : Connexion IA obligatoire avant de démarrer -->
	<div class="step-block" class:is-ready={isAiReady}>
		<div class="step-header">
			<span class="step-num" class:is-done={isAiReady}>
				{#if isAiReady}<Check size={13} />{:else}1{/if}
			</span>
			<div class="step-meta">
				<strong>{m.clone_step1_title()}</strong>
				<span class="step-status" class:is-ok={isAiReady}>{activeAiSummary}</span>
			</div>
			{#if isAiReady}
				<button
					type="button"
					class="btn-link"
					onclick={() => (showAiPanel = !showAiPanel)}
					disabled={phase === 'running'}
				>
					{showAiPanel ? m.common_close() : m.clone_ai_change()}
				</button>
			{/if}
		</div>

		{#if !isAiReady || showAiPanel}
			<div class="step-body">
				<AiConnectionPanel
					{siteId}
					canConfigure={writable}
					hideWorkersAi
					initialSettings={aiSettings}
					onSettingsChange={(next) => {
						aiSettings = next;
						if (isAiKeyProvider(next.provider) && next.keys[next.provider].hasKey) {
							showAiPanel = false;
						}
					}}
					onLocalChange={(next) => {
						localAi = next;
						if (next.enabled && next.model) {
							showAiPanel = false;
						}
					}}
				/>
			</div>
		{/if}
	</div>

	<!-- Étape 2 : URL du site et bouton Cloner -->
	<div class="step-block" class:is-locked={!isAiReady}>
		<div class="step-header">
			<span class="step-num" class:is-done={phase === 'done'}>
				{#if phase === 'done'}<Check size={13} />{:else}2{/if}
			</span>
			<div class="step-meta">
				<strong>{m.clone_step2_title()}</strong>
				{#if !isAiReady}
					<span class="step-status">{m.clone_step2_locked()}</span>
				{/if}
			</div>
		</div>

		<div class="step-body">
			<form
				class="clone-form"
				onsubmit={(e) => {
					e.preventDefault();
					void startClone();
				}}
			>
				<div class="url-row">
					<input
						type="url"
						inputmode="url"
						autocomplete="off"
						class="url-input"
						placeholder={m.clone_url_placeholder()}
						aria-label={m.clone_url_label()}
						maxlength={2000}
						bind:value={sourceUrl}
						disabled={!isAiReady || phase === 'running'}
						required
					/>
					{#if phase === 'running'}
						<button type="button" class="btn-stop" onclick={stopClone}>
							<X size={15} />
							<span>{m.clone_stop()}</span>
						</button>
					{:else}
						<button type="submit" class="btn-clone" disabled={!canStart}>
							<Sparkles size={15} />
							<span>{m.clone_btn()}</span>
						</button>
					{/if}
				</div>

				<div class="clone-options">
					<label class="opt-check">
						<input
							type="checkbox"
							bind:checked={includeLookAndMenus}
							disabled={!isAiReady || phase === 'running'}
						/>
						<span>{m.clone_opt_look_menus()}</span>
					</label>

					<label class="opt-select">
						<span>{m.clone_opt_max_pages()}</span>
						<select bind:value={maxPages} disabled={!isAiReady || phase === 'running'}>
							<option value={10}>10</option>
							<option value={20}>20</option>
							<option value={35}>35</option>
							<option value={50}>50</option>
						</select>
					</label>
				</div>
			</form>

			{#if !isOnline}
				<p class="clone-alert is-warn" role="alert">
					<TriangleAlert size={15} />
					<span>{m.clone_offline_warning()}</span>
				</p>
			{/if}

			{#if fatalError}
				<p class="clone-alert is-err" role="alert">
					<AlertCircle size={15} />
					<span>{fatalError}</span>
				</p>
			{/if}

			{#if phase === 'running'}
				<div class="stay-online" role="status">
					<Loader2 size={15} class="spin" />
					<span>{m.clone_stay_online_notice()}</span>
				</div>
			{/if}

			{#if phase === 'running' || phase === 'done' || phase === 'stopped'}
				<div class="progress-box">
					<div class="progress-head">
						<span class="progress-step">{currentStep}</span>
						<span class="progress-pct">{progressPct}%</span>
					</div>
					<div
						class="progress-bar"
						role="progressbar"
						aria-valuemin={0}
						aria-valuemax={100}
						aria-valuenow={progressPct}
						aria-label={currentStep}
					>
						<div class="progress-fill" class:is-done={phase === 'done'} style:width="{progressPct}%"></div>
					</div>
				</div>
			{/if}

			{#if pageItems.length > 0}
				<ul class="page-progress-list">
					{#each pageItems as item (item.url)}
						<li class="page-progress-row" class:is-active={item.status === 'running'}>
							<span class="page-state-icon">
								{#if item.status === 'running'}
									<Loader2 size={14} class="spin" />
								{:else if item.status === 'done'}
									<Check size={14} class="icon-ok" />
								{:else if item.status === 'error' || item.status === 'skipped'}
									<TriangleAlert size={14} class="icon-warn" />
								{:else}
									<span class="dot-pending"></span>
								{/if}
							</span>
							<div class="page-row-main">
								<span class="page-row-title">{item.title}</span>
								<code class="page-row-path">{item.path}</code>
								{#if item.message}
									<span class="page-row-note">{item.message}</span>
								{/if}
							</div>
							{#if item.status === 'done' && item.pageId}
								<a
									class="page-edit-link"
									href="/app/sites/{siteId}/editor?page={item.pageId}"
									target="_blank"
									rel="noopener noreferrer"
								>
									<span>{m.common_edit()}</span>
									<ExternalLink size={12} />
								</a>
							{/if}
						</li>
					{/each}
				</ul>
			{/if}

			{#if phase === 'done' || phase === 'stopped'}
				<div class="clone-summary" role="status">
					<div class="summary-stats">
						<span>{m.clone_summary_pages({ n: String(summary.pagesDone) })}</span>
						<span>{m.clone_summary_images({ n: String(summary.imagesImported) })}</span>
						{#if summary.stylesApplied}
							<span>{m.clone_summary_styles()}</span>
						{/if}
						{#if summary.menusSaved > 0}
							<span>{m.clone_summary_menus({ n: String(summary.menusSaved) })}</span>
						{/if}
					</div>
					<p class="summary-hint">{m.clone_drafts_hint()}</p>
					<div class="summary-actions">
						<a class="btn-clone" href="/app/sites/{siteId}/pages">{m.clone_open_pages()}</a>
						{#if summary.homePageId}
							<a class="btn-secondary" href="/app/sites/{siteId}/editor?page={summary.homePageId}">
								{m.clone_open_home()}
							</a>
						{/if}
					</div>
				</div>
			{/if}
		</div>
	</div>
</section>

<style>
	.clone-card {
		display: flex;
		flex-direction: column;
		gap: 16px;
		padding: 24px;
		border: 1px solid var(--color-border);
		border-radius: 16px;
		background: var(--color-bg-primary);
	}

	.clone-head-title {
		display: flex;
		align-items: flex-start;
		gap: 12px;
	}

	.clone-icon {
		width: 36px;
		height: 36px;
		border-radius: 10px;
		display: inline-flex;
		align-items: center;
		justify-content: center;
		background: var(--color-primary-50, color-mix(in srgb, var(--color-primary) 12%, transparent));
		color: var(--color-primary);
		flex-shrink: 0;
	}

	h2 {
		margin: 0;
		font-size: 17px;
		font-weight: 700;
		color: var(--color-text-primary);
	}

	.clone-sub {
		margin: 4px 0 0;
		font-size: 13px;
		line-height: 1.5;
		color: var(--color-text-secondary);
	}

	.step-block {
		border: 1px solid var(--color-border);
		border-radius: 12px;
		padding: 14px 16px;
		background: var(--color-bg-secondary);
		display: flex;
		flex-direction: column;
		gap: 12px;
	}

	.step-block.is-ready {
		border-color: color-mix(in srgb, #16a34a 35%, var(--color-border));
	}

	.step-block.is-locked {
		opacity: 0.72;
	}

	.step-header {
		display: flex;
		align-items: center;
		gap: 10px;
	}

	.step-num {
		width: 24px;
		height: 24px;
		border-radius: 999px;
		display: inline-flex;
		align-items: center;
		justify-content: center;
		font-size: 12px;
		font-weight: 700;
		background: var(--color-bg-tertiary);
		color: var(--color-text-primary);
		flex-shrink: 0;
	}

	.step-num.is-done {
		background: #16a34a;
		color: #ffffff;
	}

	.step-meta {
		flex: 1;
		min-width: 0;
		display: flex;
		flex-direction: column;
		gap: 2px;
	}

	.step-meta strong {
		font-size: 14px;
		color: var(--color-text-primary);
	}

	.step-status {
		font-size: 12px;
		color: var(--color-text-secondary);
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.step-status.is-ok {
		color: #15803d;
		font-weight: 500;
	}

	.btn-link {
		border: none;
		background: transparent;
		color: var(--color-primary);
		font-size: 12.5px;
		font-weight: 600;
		cursor: pointer;
		padding: 4px 6px;
	}

	.btn-link:disabled {
		opacity: 0.5;
		cursor: default;
	}

	.step-body {
		display: flex;
		flex-direction: column;
		gap: 12px;
	}

	.clone-form {
		display: flex;
		flex-direction: column;
		gap: 10px;
	}

	.url-row {
		display: flex;
		gap: 8px;
		align-items: stretch;
	}

	.url-input {
		flex: 1;
		min-width: 0;
		padding: 10px 12px;
		border: 1px solid var(--color-border);
		border-radius: 10px;
		background: var(--color-bg-primary);
		color: var(--color-text-primary);
		font: inherit;
		font-size: 14px;
	}

	.url-input:focus-visible {
		outline: 2px solid var(--color-primary);
		outline-offset: 1px;
	}

	.btn-clone,
	.btn-stop,
	.btn-secondary {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		gap: 7px;
		padding: 10px 18px;
		border-radius: 10px;
		font-size: 14px;
		font-weight: 600;
		cursor: pointer;
		text-decoration: none;
		white-space: nowrap;
		border: 1px solid transparent;
	}

	.btn-clone {
		background: var(--color-primary);
		color: var(--color-on-primary);
	}

	.btn-clone:disabled {
		opacity: 0.55;
		cursor: not-allowed;
	}

	.btn-stop {
		background: var(--color-error-bg, color-mix(in srgb, #dc2626 12%, transparent));
		color: var(--color-error, #dc2626);
		border-color: color-mix(in srgb, #dc2626 30%, transparent);
	}

	.btn-secondary {
		background: var(--color-bg-primary);
		color: var(--color-text-primary);
		border-color: var(--color-border);
	}

	.clone-options {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: 10px;
		font-size: 13px;
		color: var(--color-text-secondary);
	}

	.opt-check,
	.opt-select {
		display: inline-flex;
		align-items: center;
		gap: 7px;
	}

	.opt-check input {
		accent-color: var(--color-primary);
	}

	.opt-select select {
		padding: 4px 8px;
		border-radius: 8px;
		border: 1px solid var(--color-border);
		background: var(--color-bg-primary);
		color: var(--color-text-primary);
		font: inherit;
	}

	.stay-online,
	.clone-alert {
		display: flex;
		align-items: center;
		gap: 8px;
		margin: 0;
		padding: 10px 12px;
		border-radius: 10px;
		font-size: 13px;
		line-height: 1.45;
	}

	.stay-online {
		background: color-mix(in srgb, var(--color-primary) 10%, var(--color-bg-primary));
		border: 1px solid color-mix(in srgb, var(--color-primary) 30%, transparent);
		color: var(--color-text-primary);
		font-weight: 500;
	}

	.clone-alert.is-warn {
		background: color-mix(in srgb, #f59e0b 14%, var(--color-bg-primary));
		color: #92400e;
	}

	.clone-alert.is-err {
		background: var(--color-error-bg, color-mix(in srgb, #dc2626 12%, var(--color-bg-primary)));
		color: var(--color-error, #dc2626);
	}

	.progress-box {
		display: flex;
		flex-direction: column;
		gap: 6px;
	}

	.progress-head {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 8px;
		font-size: 13px;
	}

	.progress-step {
		color: var(--color-text-primary);
		font-weight: 500;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.progress-pct {
		font-variant-numeric: tabular-nums;
		font-weight: 700;
		color: var(--color-primary);
	}

	.progress-bar {
		height: 10px;
		border-radius: 999px;
		background: var(--color-bg-tertiary);
		overflow: hidden;
	}

	.progress-fill {
		height: 100%;
		border-radius: 999px;
		background: var(--color-primary);
		transition: width 240ms ease;
	}

	.progress-fill.is-done {
		background: #16a34a;
	}

	.page-progress-list {
		list-style: none;
		margin: 0;
		padding: 0;
		display: flex;
		flex-direction: column;
		gap: 6px;
		max-height: 280px;
		overflow-y: auto;
	}

	.page-progress-row {
		display: flex;
		align-items: center;
		gap: 10px;
		padding: 8px 10px;
		border-radius: 8px;
		background: var(--color-bg-primary);
		border: 1px solid var(--color-border);
		font-size: 13px;
	}

	.page-progress-row.is-active {
		border-color: var(--color-primary);
	}

	.page-state-icon {
		width: 16px;
		height: 16px;
		display: inline-flex;
		align-items: center;
		justify-content: center;
		flex-shrink: 0;
		color: var(--color-primary);
	}

	.page-state-icon :global(.icon-ok) {
		color: #16a34a;
	}

	.page-state-icon :global(.icon-warn) {
		color: #d97706;
	}

	.dot-pending {
		width: 7px;
		height: 7px;
		border-radius: 50%;
		background: var(--color-border-hover, var(--color-border));
	}

	.page-row-main {
		flex: 1;
		min-width: 0;
		display: flex;
		flex-wrap: wrap;
		align-items: baseline;
		gap: 6px;
	}

	.page-row-title {
		font-weight: 500;
		color: var(--color-text-primary);
	}

	.page-row-path {
		font-size: 11.5px;
		color: var(--color-text-muted);
		font-family: var(--font-mono, ui-monospace, monospace);
	}

	.page-row-note {
		width: 100%;
		font-size: 12px;
		color: var(--color-text-secondary);
	}

	.page-edit-link {
		display: inline-flex;
		align-items: center;
		gap: 4px;
		font-size: 12px;
		font-weight: 600;
		color: var(--color-primary);
		text-decoration: none;
		white-space: nowrap;
	}

	.page-edit-link:hover {
		text-decoration: underline;
	}

	.clone-summary {
		display: flex;
		flex-direction: column;
		gap: 10px;
		padding: 14px 16px;
		border-radius: 12px;
		background: color-mix(in srgb, #16a34a 8%, var(--color-bg-primary));
		border: 1px solid color-mix(in srgb, #16a34a 30%, transparent);
	}

	.summary-stats {
		display: flex;
		flex-wrap: wrap;
		gap: 10px 16px;
		font-size: 13.5px;
		font-weight: 600;
		color: var(--color-text-primary);
	}

	.summary-hint {
		margin: 0;
		font-size: 12.5px;
		color: var(--color-text-secondary);
	}

	.summary-actions {
		display: flex;
		flex-wrap: wrap;
		gap: 8px;
	}

	:global(.spin) {
		animation: clone-spin 900ms linear infinite;
	}

	@keyframes clone-spin {
		to {
			transform: rotate(360deg);
		}
	}

	@media (max-width: 640px) {
		.url-row {
			flex-direction: column;
		}
	}
</style>
