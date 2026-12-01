<!--
  LIGHTFRAME — Vérification de toutes les pages en ligne.
  Chaque page est lue comme un visiteur anonyme (sans cookie) : c'est la version que voient les moteurs.
-->
<script lang="ts">
	import { ExternalLink, Edit, Loader2, Search } from '#lib/components/icons.js';
	import {
		auditFacts,
		duplicatesBy,
		fetchSeoFacts,
		type SeoCheck,
		type SeoFacts
	} from '#lib/utils/seo-audit.js';
	import SeoChecks from './SeoChecks.svelte';
	import { m } from '#lib/paraglide/messages.js';

	interface Target {
		path: string;
		label: string;
		kind: 'page' | 'artwork';
		editId: string;
	}

	let {
		targets,
		truncated,
		basePath
	}: { targets: Target[]; truncated: boolean; basePath: string } = $props();

	type Outcome = { target: Target; facts: SeoFacts | null; failure: string | null };

	let running = $state(false);
	let done = $state(0);
	let outcomes = $state<Outcome[]>([]);

	const CONCURRENCY = 4;

	async function run() {
		running = true;
		done = 0;
		const collected: Outcome[] = [];
		let next = 0;
		async function worker() {
			while (next < targets.length) {
				const target = targets[next++];
				try {
					const facts = await fetchSeoFacts(target.path, { credentials: 'omit', cache: 'no-store' });
					collected.push({ target, facts, failure: null });
				} catch (cause) {
					collected.push({
						target,
						facts: null,
						failure: cause instanceof Error ? cause.message : m.seo_unreadable()
					});
				}
				done += 1;
			}
		}
		await Promise.all(Array.from({ length: Math.min(CONCURRENCY, targets.length) }, worker));
		outcomes = collected;
		running = false;
	}

	type Row = Outcome & { checks: SeoCheck[]; errors: number; warnings: number };

	let rows = $derived.by((): Row[] => {
		const readable = outcomes.filter((outcome) => outcome.facts);
		const sameTitle = duplicatesBy(readable, (o) => o.facts?.title ?? '', (o) => o.target.path);
		const sameDescription = duplicatesBy(readable, (o) => o.facts?.description ?? '', (o) => o.target.path);
		return outcomes
			.map((outcome) => {
				const checks: SeoCheck[] = outcome.facts
					? auditFacts(outcome.facts, {
							sameTitleAs: sameTitle.get(outcome),
							sameDescriptionAs: sameDescription.get(outcome)
						})
					: [{ id: 'fetch', level: 'error', label: outcome.failure ?? m.seo_unreadable() }];
				return {
					...outcome,
					checks,
					errors: checks.filter((check) => check.level === 'error').length,
					warnings: checks.filter((check) => check.level === 'warning').length
				};
			})
			.sort((a, b) => b.errors - a.errors || b.warnings - a.warnings || a.target.path.localeCompare(b.target.path));
	});

	let summary = $derived({
		clean: rows.filter((row) => row.errors === 0 && row.warnings === 0).length,
		warnings: rows.filter((row) => row.errors === 0 && row.warnings > 0).length,
		errors: rows.filter((row) => row.errors > 0).length
	});

	function editHref(target: Target): string {
		return target.kind === 'page'
			? `${basePath}/editor?page=${target.editId}`
			: `${basePath}/artworks/${target.editId}`;
	}
</script>

<section class="panel" aria-labelledby="audit-title">
	<div class="panel-head">
		<div>
			<h2 id="audit-title">{m.seo_audit_title()}</h2>
			<p class="lead">{m.seo_audit_lead()}</p>
		</div>
		<button type="button" class="primary" onclick={run} disabled={running || targets.length === 0}>
			{#if running}
				<Loader2 size={15} class="spin" />
				{done} / {targets.length}
			{:else}
				<Search size={15} />
				{outcomes.length ? m.seo_rerun() : m.seo_run()}
			{/if}
		</button>
	</div>

	{#if targets.length === 0}
		<p class="empty">{m.seo_audit_empty()}</p>
	{:else if truncated}
		<p class="note">{m.seo_audit_truncated({ count: targets.length })}</p>
	{/if}

	{#if rows.length}
		<div class="summary" role="status">
			<span class="pill pill-ok">{m.seo_clean({ count: summary.clean })}</span>
			<span class="pill pill-warning">{m.seo_improve({ count: summary.warnings })}</span>
			<span class="pill pill-error">{m.seo_fix({ count: summary.errors })}</span>
		</div>

		<ul class="rows">
			{#each rows as row (row.target.path)}
				<li class="row">
					<details open={row.errors > 0}>
						<summary>
							<span class="row-title">
								<span class="label">{row.target.label}</span>
								<span class="path">{row.target.path}</span>
							</span>
							<span class="counts">
								{#if row.errors}<span class="count count-error">{row.errors}</span>{/if}
								{#if row.warnings}<span class="count count-warning">{row.warnings}</span>{/if}
								{#if !row.errors && !row.warnings}<span class="count count-ok">OK</span>{/if}
							</span>
						</summary>
						<div class="row-body">
							<SeoChecks checks={row.checks} />
							<div class="row-actions">
								<a class="link" href={editHref(row.target)}><Edit size={14} /> {m.common_edit()}</a>
								<a class="link" href={row.target.path} target="_blank" rel="noreferrer">
									<ExternalLink size={14} /> {m.seo_view_page()}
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

	.lead {
		margin: 6px 0 0;
		max-width: 62ch;
		font-size: 14px;
		line-height: 1.6;
		color: var(--color-text-secondary);
	}

	.primary {
		display: inline-flex;
		align-items: center;
		gap: 8px;
		padding: 11px 20px;
		border: none;
		border-radius: 12px;
		background: var(--color-text-primary);
		color: var(--color-bg-primary);
		font: 600 14px/1 ui-sans-serif, system-ui, sans-serif;
		cursor: pointer;
		transition: all 200ms ease-out;
	}

	.primary:hover:not(:disabled) {
		transform: translateY(-1px);
		opacity: 0.92;
	}

	.primary:focus-visible {
		outline: 2px solid var(--color-border-focus);
		outline-offset: 2px;
	}

	.primary:disabled {
		cursor: progress;
		opacity: 0.7;
	}

	.empty,
	.note {
		margin: 0;
		font-size: 14px;
		color: var(--color-text-secondary);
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

	.pill-ok {
		background: var(--color-success-bg);
		color: var(--color-success);
	}

	.pill-warning {
		background: var(--color-warning-bg);
		color: #b45309;
	}

	.pill-error {
		background: var(--color-error-bg);
		color: var(--color-error);
	}

	:global([data-theme='dark']) .pill-warning,
	:global([data-theme='dark']) .count-warning {
		color: var(--color-warning-light);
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

	.count-error {
		background: var(--color-error-bg);
		color: var(--color-error);
	}

	.count-warning {
		background: var(--color-warning-bg);
		color: #b45309;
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

	:global(.spin) {
		animation: spin 1s linear infinite;
	}

	@keyframes spin {
		to {
			transform: rotate(360deg);
		}
	}
</style>
