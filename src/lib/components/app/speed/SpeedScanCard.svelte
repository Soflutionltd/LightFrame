<!--
  LIGHTFRAME - Vitesse : diagnostic du CMS pour une page. Les défauts relevés dans son HTML rendu,
  règle par règle, avec les fichiers concernés. Aucun appel à Google.
-->
<script lang="ts">
	import { enhance, type SubmitFunction } from '$app/forms';
	import { Gauge, Loader2 } from '#lib/components/icons.js';
	import type { SpeedRuleId, SpeedScan } from '#lib/types/speed.js';
	import { m } from '#lib/paraglide/messages.js';
	import { getLocale } from '#lib/i18n.js';
	import { fileName, formatBytes } from './format';

	let { scan, path }: { scan: SpeedScan | null; path: string } = $props();

	const RULES: Record<SpeedRuleId, { title: () => string; text: () => string }> = {
		'image-unsized': { title: m.speed_rule_image_unsized_title, text: m.speed_rule_image_unsized_text },
		'image-eager': { title: m.speed_rule_image_eager_title, text: m.speed_rule_image_eager_text },
		'image-no-srcset': { title: m.speed_rule_image_no_srcset_title, text: m.speed_rule_image_no_srcset_text },
		'image-legacy-format': { title: m.speed_rule_image_legacy_format_title, text: m.speed_rule_image_legacy_format_text },
		'script-blocking': { title: m.speed_rule_script_blocking_title, text: m.speed_rule_script_blocking_text },
		'script-third-party': { title: m.speed_rule_script_third_party_title, text: m.speed_rule_script_third_party_text },
		'style-blocking': { title: m.speed_rule_style_blocking_title, text: m.speed_rule_style_blocking_text },
		'font-preload-crossorigin': { title: m.speed_rule_font_preload_crossorigin_title, text: m.speed_rule_font_preload_crossorigin_text }
	};

	let scanning = $state(false);

	function formatDate(iso: string): string {
		return new Intl.DateTimeFormat(getLocale(), { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }).format(new Date(iso));
	}

	const onScan: SubmitFunction = () => {
		scanning = true;
		return async ({ update }) => {
			await update();
			scanning = false;
		};
	};
</script>

<section class="card">
	<div class="card-head">
		<div>
			<h2 class="card-title">{m.speed_scan_title()}</h2>
			<p class="card-meta">{scan ? m.speed_scan_hint({ date: formatDate(scan.scannedAt) }) : m.speed_scan_never()}</p>
		</div>
		<form method="POST" action="?/scan" use:enhance={onScan}>
			<input type="hidden" name="path" value={path} />
			<button type="submit" class="ghost" disabled={scanning}>
				{#if scanning}<span class="spin"><Loader2 size={13} /></span>{:else}<Gauge size={13} />{/if}
				{m.speed_scan_run()}
			</button>
		</form>
	</div>

	{#if scan}
		<p class="counts">
			{m.speed_scan_counts({ images: scan.images, scripts: scan.scripts, stylesheets: scan.stylesheets, size: formatBytes(scan.htmlBytes) })}
		</p>
		{#if scan.issues.length === 0}
			<p class="state">{m.speed_scan_clean()}</p>
		{:else}
			<ul class="issues">
				{#each scan.issues as issue (issue.rule)}
					<li>
						<p class="issue-title">
							{RULES[issue.rule].title()}
							<span class="issue-count">{issue.resources.length}</span>
						</p>
						<p class="issue-text">{RULES[issue.rule].text()}</p>
						<ul class="files">
							{#each issue.resources as resource (resource.url)}
								<li>
									<span class="file" title={resource.url}>{fileName(resource.url)}</span>
									{#if resource.label}<span class="file-label">{resource.label}</span>{/if}
								</li>
							{/each}
						</ul>
					</li>
				{/each}
			</ul>
		{/if}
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

	.card-head {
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

	.card-meta,
	.counts,
	.state,
	.issue-text {
		margin: 6px 0 0;
		font-size: 13px;
		line-height: 1.55;
		color: var(--color-text-secondary);
	}

	.counts {
		margin-top: 14px;
	}

	.issues,
	.files {
		margin: 0;
		padding: 0;
		list-style: none;
	}

	.issues > li {
		margin-top: 16px;
		padding-top: 16px;
		border-top: 1px solid var(--color-border);
	}

	.issue-title {
		display: flex;
		align-items: baseline;
		gap: 8px;
		margin: 0;
		font-size: 13.5px;
		font-weight: 600;
		color: var(--color-text-primary);
	}

	.issue-count {
		font-variant-numeric: tabular-nums;
		color: var(--color-warning);
	}

	.files {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(260px, 1fr));
		gap: 6px 24px;
		margin-top: 10px;
	}

	.files li {
		min-width: 0;
		font-size: 13px;
		color: var(--color-text-primary);
	}

	.file,
	.file-label {
		display: block;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.file-label {
		font-size: 12px;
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

	.ghost:focus-visible {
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

	@media (prefers-reduced-motion: reduce) {
		.spin {
			animation: none;
		}
	}
</style>
