<!--
  LIGHTFRAME — Audit SEO du site entier.
  Le serveur lit chaque page publiée comme un visiteur anonyme (ce que voient les moteurs) et garde
  ce qu'il relève ; l'écran lance l'analyse par lots et montre le résultat enregistré. « Corriger »
  change un seul champ (titre ou description SEO d'une page), après relecture par la personne.
-->
<script lang="ts">
	import { deserialize, enhance, type SubmitFunction } from '$app/forms';
	import { invalidateAll } from '$app/navigation';
	import { AlertCircle, Ban, Check, Edit, ExternalLink, HelpCircle, Info, Loader2, Search } from '#lib/components/icons.js';
	import { SEO_RULE_LABELS, SITE_CHECK_LABELS, siteCheckProblem } from '#lib/utils/seo-rule-labels.js';
	import type { SeoAuditIssue, SeoAuditPage, SeoFixField, SiteCheck, SiteSeoAudit } from '#lib/types/seo-audit.js';
	import { m } from '#lib/paraglide/messages.js';
	import { getLocale } from '#lib/paraglide/runtime.js';

	type Range = { min: number; max: number };

	let {
		audit,
		paths,
		batch,
		basePath,
		canFix,
		fixRanges
	}: {
		audit: SiteSeoAudit;
		paths: string[];
		batch: number;
		basePath: string;
		canFix: boolean;
		fixRanges: Record<SeoFixField, Range>;
	} = $props();

	/** Éléments montrés par défaut : le reste est compté. */
	const SHOWN_ITEMS = 5;
	const LEVEL_ORDER = { error: 0, warning: 1, info: 2 } as const;

	let progress = $state<{ done: number; total: number } | null>(null);
	let analyzeError = $state<string | null>(null);
	let unread = $state(0);

	async function analyzeChunk(chunk: string[], first: boolean): Promise<{ unread: number } | null> {
		const body = new FormData();
		for (const path of chunk) body.append('path', path);
		if (first) body.append('first', '1');
		const response = await fetch('?/analyze', { method: 'POST', body, headers: { 'x-sveltekit-action': 'true' } });
		const result = deserialize(await response.text());
		if (result.type === 'success' && typeof result.data?.unread === 'number') return { unread: result.data.unread };
		return null;
	}

	async function analyze(): Promise<void> {
		analyzeError = null;
		unread = 0;
		progress = { done: 0, total: paths.length };
		try {
			for (let start = 0; start < paths.length; start += batch) {
				const chunk = paths.slice(start, start + batch);
				const outcome = await analyzeChunk(chunk, start === 0);
				if (!outcome) {
					analyzeError = m.seo_audit_failed();
					break;
				}
				unread += outcome.unread;
				progress = { done: Math.min(start + batch, paths.length), total: paths.length };
			}
			await invalidateAll();
		} catch {
			analyzeError = m.seo_audit_failed();
		} finally {
			progress = null;
		}
	}

	function formatDate(iso: string): string {
		return new Intl.DateTimeFormat(getLocale(), { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }).format(new Date(iso));
	}

	function editHref(page: SeoAuditPage): string {
		return page.kind === 'page' ? `${basePath}/editor?page=${page.editId}` : `${basePath}/artworks/${page.editId}`;
	}

	function counts(page: SeoAuditPage) {
		return {
			errors: page.issues.filter((issue) => issue.level === 'error').length,
			warnings: page.issues.filter((issue) => issue.level === 'warning').length,
			tips: page.issues.filter((issue) => issue.level === 'info').length
		};
	}

	function sortedIssues(page: SeoAuditPage): SeoAuditIssue[] {
		return [...page.issues].sort((a, b) => LEVEL_ORDER[a.level] - LEVEL_ORDER[b.level]);
	}

	/** Un seul bouton « Corriger » par champ et par page, sur le premier défaut qui le concerne. */
	function fixable(page: SeoAuditPage, index: number): SeoFixField | null {
		const issues = sortedIssues(page);
		const field = issues[index]?.fix ?? null;
		if (!field || !canFix || !page.seo) return null;
		return issues.findIndex((issue) => issue.fix === field) === index ? field : null;
	}

	function siteCheckText(check: SiteCheck): string {
		if (check.passed === null) return m.seo_site_unknown();
		if (!check.passed) return siteCheckProblem(check.id, check.detail);
		return check.id === 'sitemap' && check.detail ? m.seo_site_sitemap_passed({ count: Number(check.detail) }) : m.seo_site_ok();
	}

	// Correction en cours : une seule à la fois.
	let editing = $state<{ path: string; field: SeoFixField; value: string } | null>(null);
	let saving = $state(false);
	let fixMessage = $state<{ path: string; text: string; ok: boolean } | null>(null);

	function startFix(page: SeoAuditPage, field: SeoFixField): void {
		const current = field === 'title' ? page.seo?.title || page.label : (page.seo?.description ?? '');
		editing = { path: page.path, field, value: current };
		fixMessage = null;
	}

	const onFix: SubmitFunction = () => {
		saving = true;
		const path = editing?.path ?? '';
		return async ({ result, update }) => {
			saving = false;
			if (result.type === 'success') {
				editing = null;
				fixMessage = { path, text: m.seo_fix_saved(), ok: true };
				await update({ reset: false });
			} else {
				const message = result.type === 'failure' && typeof result.data?.message === 'string' ? result.data.message : m.seo_fix_failed();
				fixMessage = { path, text: message, ok: false };
			}
		};
	};

	let neverRun = $derived(audit.siteCheckedAt === null && audit.pages.length === 0);
	let percent = $derived(progress && progress.total > 0 ? Math.round((progress.done / progress.total) * 100) : 0);
</script>

<section class="panel" aria-labelledby="audit-title">
	<div class="panel-head">
		<div>
			<h2 id="audit-title">{m.seo_audit_title()}</h2>
			<p class="lead">{m.seo_audit_lead()}</p>
			{#if audit.siteCheckedAt}
				<p class="meta">{m.seo_audit_checked_at({ date: formatDate(audit.siteCheckedAt) })}</p>
			{/if}
		</div>
		<button type="button" class="primary" onclick={analyze} disabled={progress !== null || paths.length === 0}>
			{#if progress}
				<Loader2 size={15} class="spin" />
				{progress.done} / {progress.total}
			{:else}
				<Search size={15} />
				{neverRun ? m.seo_run() : m.seo_rerun()}
			{/if}
		</button>
	</div>

	{#if progress}
		<div class="bar" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent} aria-label={m.seo_audit_title()}>
			<span style:width="{percent}%"></span>
		</div>
	{/if}
	{#if analyzeError}
		<p class="alert" role="alert">{analyzeError}</p>
	{/if}
	{#if unread > 0 && !progress}
		<p class="note" role="status">{m.seo_audit_unread({ count: unread })}</p>
	{/if}

	{#if paths.length === 0}
		<p class="empty">{m.seo_audit_empty()}</p>
	{:else if neverRun}
		<p class="empty">{m.seo_audit_never()}</p>
	{:else}
		<div class="summary" role="status">
			<span class="pill pill-error">{m.seo_fix({ count: audit.totals.error })}</span>
			<span class="pill pill-warning">{m.seo_improve({ count: audit.totals.warning })}</span>
			<span class="pill pill-info">{m.seo_tips({ count: audit.totals.info })}</span>
		</div>
		{#if audit.unscanned > 0}
			<p class="note">{m.seo_audit_unscanned({ count: audit.unscanned })}</p>
		{/if}

		<h3>{m.seo_site_title()}</h3>
		<ul class="checks">
			{#each audit.site as check (check.id)}
				<li class="check">
					<span class="icon icon-{check.passed === null ? 'unknown' : check.passed ? 'ok' : 'error'}" aria-hidden="true">
						{#if check.passed === null}
							<HelpCircle size={15} />
						{:else if check.passed}
							<Check size={15} />
						{:else}
							<Ban size={15} />
						{/if}
					</span>
					<span class="check-text">
						<strong>{SITE_CHECK_LABELS[check.id]()}</strong>
						<span>{siteCheckText(check)}</span>
					</span>
				</li>
			{/each}
		</ul>

		<h3>{m.seo_pages_title()}</h3>
		<ul class="rows">
			{#each audit.pages as page (page.path)}
				{@const total = counts(page)}
				<li class="row">
					<details open={total.errors > 0 || editing?.path === page.path || fixMessage?.path === page.path}>
						<summary>
							<span class="row-title">
								<span class="label">{page.label}</span>
								<span class="path">{page.path}</span>
							</span>
							<span class="counts">
								{#if total.errors}<span class="count count-error">{total.errors}</span>{/if}
								{#if total.warnings}<span class="count count-warning">{total.warnings}</span>{/if}
								{#if total.tips}<span class="count count-info">{total.tips}</span>{/if}
								{#if !page.issues.length}<span class="count count-ok">{m.seo_page_ok()}</span>{/if}
							</span>
						</summary>
						<div class="row-body">
							{#if page.issues.length === 0}
								<p class="note">{m.seo_page_clean()}</p>
							{:else}
								<ul class="issues">
									{#each sortedIssues(page) as issue, index (issue.rule)}
										{@const field = fixable(page, index)}
										<li class="issue issue-{issue.level}">
											<span class="icon" aria-hidden="true">
												{#if issue.level === 'error'}
													<Ban size={14} />
												{:else if issue.level === 'warning'}
													<AlertCircle size={14} />
												{:else}
													<Info size={14} />
												{/if}
											</span>
											<span class="issue-text">
												<span class="sr-only">
													{issue.level === 'error' ? m.seo_level_error() : issue.level === 'warning' ? m.seo_level_warning() : m.seo_level_info()}
												</span>
												<span class="issue-label">
													{SEO_RULE_LABELS[issue.rule]()}
													{#if issue.count !== null}<span class="issue-count">{issue.total ? `${issue.count} / ${issue.total}` : issue.count}</span>{/if}
												</span>
												{#if issue.items.length}
													<span class="items">
														{issue.items.slice(0, SHOWN_ITEMS).join(' · ')}
														{#if issue.items.length > SHOWN_ITEMS}
															{m.seo_items_more({ count: issue.items.length - SHOWN_ITEMS })}
														{/if}
													</span>
												{/if}
											</span>
											{#if field && editing?.path !== page.path}
												<button type="button" class="fix" onclick={() => startFix(page, field)}>{m.seo_fix_button()}</button>
											{/if}
										</li>
									{/each}
								</ul>
							{/if}

							{#if editing && editing.path === page.path}
								{@const range = fixRanges[editing.field]}
								<form class="fix-form" method="POST" action="?/fix" use:enhance={onFix}>
									<input type="hidden" name="pageId" value={page.editId} />
									<input type="hidden" name="field" value={editing.field} />
									<label for="fix-{page.editId}">
										{editing.field === 'title' ? m.seo_fix_title_label() : m.seo_fix_description_label()}
									</label>
									{#if editing.field === 'title'}
										<input id="fix-{page.editId}" name="value" type="text" bind:value={editing.value} maxlength={200} required />
									{:else}
										<textarea id="fix-{page.editId}" name="value" rows="3" bind:value={editing.value} maxlength={500} required></textarea>
									{/if}
									<p class="counter" class:off={editing.value.trim().length < range.min || editing.value.trim().length > range.max}>
										{m.seo_fix_counter({ count: editing.value.trim().length, min: range.min, max: range.max })}
									</p>
									<p class="note">{m.seo_fix_live_note()}</p>
									<div class="fix-actions">
										<button type="submit" class="primary small" disabled={saving || !editing.value.trim()}>
											{#if saving}<Loader2 size={14} class="spin" />{/if}
											{m.common_save()}
										</button>
										<button type="button" class="ghost" onclick={() => (editing = null)} disabled={saving}>{m.common_cancel()}</button>
									</div>
								</form>
							{/if}
							{#if fixMessage && fixMessage.path === page.path}
								<p class={fixMessage.ok ? 'note' : 'alert'} role={fixMessage.ok ? 'status' : 'alert'}>{fixMessage.text}</p>
							{/if}

							<div class="row-actions">
								<a class="link" href={editHref(page)}><Edit size={14} /> {m.common_edit()}</a>
								<a class="link" href={page.path} target="_blank" rel="noreferrer">
									<ExternalLink size={14} />
									{m.seo_view_page()}
								</a>
							</div>
						</div>
					</details>
				</li>
			{/each}
		</ul>
	{/if}
</section>

<style>
	.panel {
		display: grid;
		gap: 20px;
	}

	.panel-head {
		display: flex;
		flex-wrap: wrap;
		align-items: flex-start;
		justify-content: space-between;
		gap: 16px;
	}

	h2 {
		margin: 0;
		font-size: 17px;
		font-weight: 650;
		letter-spacing: -0.01em;
		color: var(--color-text-primary);
	}

	h3 {
		margin: 8px 0 0;
		font-size: 14px;
		font-weight: 650;
		color: var(--color-text-primary);
	}

	.lead {
		margin: 6px 0 0;
		max-width: 62ch;
		font-size: 14px;
		line-height: 1.6;
		color: var(--color-text-secondary);
	}

	.meta {
		margin: 6px 0 0;
		font-size: 12.5px;
		color: var(--color-text-muted);
	}

	.primary {
		display: inline-flex;
		align-items: center;
		gap: 8px;
		min-height: 44px;
		padding: 11px 20px;
		border: none;
		border-radius: 12px;
		background: var(--color-text-primary);
		color: var(--color-bg-primary);
		font: 600 14px/1 ui-sans-serif, system-ui, sans-serif;
		cursor: pointer;
		transition: all 200ms ease-out;
	}

	.primary.small {
		min-height: 40px;
		padding: 9px 16px;
		font-size: 13px;
	}

	.primary:hover:not(:disabled) {
		transform: translateY(-1px);
		opacity: 0.92;
	}

	.primary:focus-visible,
	.ghost:focus-visible,
	.fix:focus-visible {
		outline: 2px solid var(--color-border-focus);
		outline-offset: 2px;
	}

	.primary:disabled {
		cursor: progress;
		opacity: 0.7;
	}

	.ghost {
		min-height: 40px;
		padding: 9px 16px;
		border: 1px solid var(--color-border);
		border-radius: 12px;
		background: transparent;
		color: var(--color-text-primary);
		font: 550 13px/1 ui-sans-serif, system-ui, sans-serif;
		cursor: pointer;
	}

	.bar {
		height: 6px;
		border-radius: 999px;
		background: var(--color-bg-tertiary);
		overflow: hidden;
	}

	.bar span {
		display: block;
		height: 100%;
		background: var(--color-text-primary);
		transition: width 240ms ease-out;
	}

	.empty,
	.note {
		margin: 0;
		font-size: 13.5px;
		line-height: 1.55;
		color: var(--color-text-secondary);
	}

	.alert {
		margin: 0;
		font-size: 13.5px;
		color: var(--color-error);
	}

	.summary {
		display: flex;
		flex-wrap: wrap;
		gap: 8px;
	}

	.pill {
		padding: 6px 12px;
		border-radius: 999px;
		font-size: 12.5px;
		font-weight: 600;
	}

	.pill-error,
	.count-error {
		background: var(--color-error-bg);
		color: var(--color-error);
	}

	.pill-warning,
	.count-warning {
		background: var(--color-warning-bg);
		color: #b45309;
	}

	.pill-info,
	.count-info {
		background: var(--color-bg-tertiary);
		color: var(--color-text-secondary);
	}

	:global([data-theme='dark']) .pill-warning,
	:global([data-theme='dark']) .count-warning {
		color: var(--color-warning-light);
	}

	.checks,
	.issues {
		list-style: none;
		margin: 0;
		padding: 0;
		display: grid;
		gap: 10px;
	}

	.checks {
		padding: 16px 20px;
		border: 1px solid var(--color-border);
		border-radius: 16px;
		background: var(--color-bg-primary);
	}

	.check,
	.issue {
		display: flex;
		align-items: flex-start;
		gap: 10px;
		font-size: 13.5px;
		line-height: 1.5;
		color: var(--color-text-secondary);
	}

	.check-text,
	.issue-text {
		display: grid;
		gap: 2px;
		flex: 1;
		min-width: 0;
	}

	.check-text strong,
	.issue-label {
		font-weight: 600;
		color: var(--color-text-primary);
	}

	.icon {
		display: inline-flex;
		flex-shrink: 0;
		margin-top: 2px;
	}

	.icon-ok {
		color: var(--color-success);
	}

	.icon-error,
	.issue-error .icon {
		color: var(--color-error);
	}

	.issue-warning .icon {
		color: #b45309;
	}

	.icon-unknown,
	.issue-info .icon {
		color: var(--color-text-muted);
	}

	.issue-count {
		margin-left: 6px;
		font-weight: 500;
		color: var(--color-text-muted);
	}

	.items {
		font: 12.5px/1.5 ui-monospace, SFMono-Regular, Menlo, monospace;
		color: var(--color-text-muted);
		overflow-wrap: anywhere;
	}

	.fix {
		flex-shrink: 0;
		min-height: 32px;
		padding: 6px 12px;
		border: 1px solid var(--color-border);
		border-radius: 10px;
		background: var(--color-bg-primary);
		color: var(--color-text-primary);
		font: 600 12.5px/1 ui-sans-serif, system-ui, sans-serif;
		cursor: pointer;
	}

	.fix:hover {
		background: var(--color-bg-tertiary);
	}

	.fix-form {
		display: grid;
		gap: 8px;
		padding: 16px;
		border: 1px solid var(--color-border);
		border-radius: 12px;
		background: var(--color-bg-secondary);
	}

	.fix-form label {
		font-size: 13px;
		font-weight: 600;
		color: var(--color-text-primary);
	}

	.fix-form input,
	.fix-form textarea {
		width: 100%;
		padding: 10px 12px;
		border: 1px solid var(--color-border);
		border-radius: 10px;
		background: var(--color-bg-primary);
		color: var(--color-text-primary);
		font: 14px/1.5 ui-sans-serif, system-ui, sans-serif;
		resize: vertical;
	}

	.fix-form input:focus-visible,
	.fix-form textarea:focus-visible {
		outline: 2px solid var(--color-border-focus);
		outline-offset: 1px;
	}

	.counter {
		margin: 0;
		font-size: 12.5px;
		color: var(--color-success);
	}

	.counter.off {
		color: #b45309;
	}

	.fix-actions {
		display: flex;
		flex-wrap: wrap;
		gap: 8px;
	}

	.rows {
		list-style: none;
		margin: 0;
		padding: 0;
		border: 1px solid var(--color-border);
		border-radius: 16px;
		background: var(--color-bg-primary);
		overflow: hidden;
	}

	.row + .row {
		border-top: 1px solid var(--color-border);
	}

	summary {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 16px;
		padding: 14px 20px;
		cursor: pointer;
		list-style: none;
		transition: background 180ms ease;
	}

	summary::-webkit-details-marker {
		display: none;
	}

	summary:hover {
		background: var(--color-bg-tertiary);
	}

	summary:focus-visible {
		outline: 2px solid var(--color-border-focus);
		outline-offset: -2px;
	}

	.row-title {
		display: grid;
		gap: 2px;
		min-width: 0;
	}

	.label {
		font-size: 14px;
		font-weight: 600;
		color: var(--color-text-primary);
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.path {
		font: 12.5px/1.4 ui-monospace, SFMono-Regular, Menlo, monospace;
		color: var(--color-text-muted);
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.counts {
		display: flex;
		flex-shrink: 0;
		gap: 6px;
	}

	.count {
		min-width: 26px;
		padding: 3px 8px;
		border-radius: 999px;
		font-size: 12px;
		font-weight: 650;
		text-align: center;
	}

	.count-ok {
		background: var(--color-success-bg);
		color: var(--color-success);
	}

	.row-body {
		display: grid;
		gap: 16px;
		padding: 4px 20px 20px;
	}

	.row-actions {
		display: flex;
		flex-wrap: wrap;
		gap: 16px;
	}

	.link {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		font-size: 13px;
		font-weight: 550;
		color: var(--color-primary);
		text-decoration: none;
		transition: opacity 180ms ease;
	}

	.link:hover {
		opacity: 0.8;
		text-decoration: underline;
	}

	.sr-only {
		position: absolute;
		width: 1px;
		height: 1px;
		padding: 0;
		margin: -1px;
		overflow: hidden;
		clip: rect(0, 0, 0, 0);
		white-space: nowrap;
		border: 0;
	}

	:global(.spin) {
		animation: spin 1s linear infinite;
	}

	@keyframes spin {
		to {
			transform: rotate(360deg);
		}
	}

	@media (max-width: 640px) {
		.issue {
			flex-wrap: wrap;
		}

		.fix {
			margin-left: 24px;
		}
	}
</style>
