<!--
  LIGHTFRAME — Indexation : sitemap, robots.txt et IndexNow.
-->
<script lang="ts">
	import { enhance } from '$app/forms';
	import { ExternalLink, Loader2, Zap } from '#lib/components/icons.js';
	import { m } from '#lib/paraglide/messages.js';
	import { getLocale } from '#lib/i18n.js';

	let {
		origin,
		indexNow,
		canManage,
		result = null
	}: {
		origin: string;
		indexNow: { key: string | null; lastSentAt: string | null; lastStatus: number | null; lastCount: number | null };
		canManage: boolean;
		result?: { status: number; count: number } | { message: string } | null;
	} = $props();

	let sending = $state(false);

	const STATUS_LABELS: Record<number, () => string> = {
		0: m.seo_st_0,
		200: m.seo_st_200,
		202: m.seo_st_202,
		400: m.seo_st_400,
		403: m.seo_st_403,
		422: m.seo_st_422,
		429: m.seo_st_429
	};

	function statusLabel(status: number | null): string {
		if (status === null) return '';
		return STATUS_LABELS[status]?.() ?? m.seo_st_other({ status });
	}

	function formatDate(iso: string | null): string {
		if (!iso) return '';
		return new Intl.DateTimeFormat(getLocale(), {
			day: '2-digit',
			month: 'short',
			year: 'numeric',
			hour: '2-digit',
			minute: '2-digit'
		}).format(new Date(iso));
	}
</script>

<section class="panel" aria-labelledby="indexing-title">
	<div>
		<h2 id="indexing-title">{m.seo_tab_indexing()}</h2>
		<p class="lead">{m.seo_indexing_lead()}</p>
	</div>

	<div class="files">
		<a class="file" href="/sitemap.xml" target="_blank" rel="noreferrer">
			<span>
				<strong>{m.seo_sitemap()}</strong>
				<code>{origin}/sitemap.xml</code>
			</span>
			<ExternalLink size={15} />
		</a>
		<a class="file" href="/robots.txt" target="_blank" rel="noreferrer">
			<span>
				<strong>{m.seo_robots()}</strong>
				<code>{origin}/robots.txt</code>
			</span>
			<ExternalLink size={15} />
		</a>
	</div>

	<div class="card">
		<div class="card-head">
			<div>
				<h3><Zap size={15} /> IndexNow</h3>
				<p class="text">{m.seo_indexnow_text()}</p>
			</div>
			{#if canManage}
				<form method="POST" action="?/setIndexNow" use:enhance>
					<input type="hidden" name="enabled" value={indexNow.key ? '0' : '1'} />
					<button class="toggle" class:on={Boolean(indexNow.key)} type="submit" role="switch" aria-checked={Boolean(indexNow.key)}>
						<span class="sr-only">IndexNow</span>
						<span class="knob"></span>
					</button>
				</form>
			{/if}
		</div>

		{#if indexNow.key}
			<dl class="facts">
				<div>
					<dt>{m.seo_key_file()}</dt>
					<dd><a href="/{indexNow.key}.txt" target="_blank" rel="noreferrer"><code>/{indexNow.key}.txt</code></a></dd>
				</div>
				<div>
					<dt>{m.seo_last_sent()}</dt>
					<dd>
						{#if indexNow.lastSentAt}
							{m.seo_last_sent_value({
								count: indexNow.lastCount ?? 0,
								date: formatDate(indexNow.lastSentAt),
								status: statusLabel(indexNow.lastStatus)
							})}
						{:else}
							{m.seo_never_sent()}
						{/if}
					</dd>
				</div>
			</dl>
			{#if canManage}
				<form
					method="POST"
					action="?/submitAll"
					use:enhance={() => {
						sending = true;
						return async ({ update }) => {
							sending = false;
							await update();
						};
					}}
				>
					<button class="secondary" type="submit" disabled={sending}>
						{#if sending}<Loader2 size={14} class="spin" />{/if}
						{m.seo_send_all()}
					</button>
				</form>
			{/if}
			{#if result && 'message' in result}
				<p class="error" role="alert">{result.message}</p>
			{:else if result}
				<p class="ok" role="status">{m.seo_sent({ count: result.count, status: statusLabel(result.status) })}</p>
			{/if}
		{/if}
	</div>
</section>

<style>
	.panel {
		display: grid;
		gap: 20px;
	}

	h2 {
		margin: 0;
		font-size: 17px;
		font-weight: 650;
		letter-spacing: -0.01em;
		color: var(--color-text-primary);
	}

	h3 {
		display: flex;
		align-items: center;
		gap: 8px;
		margin: 0;
		font-size: 15px;
		font-weight: 650;
		color: var(--color-text-primary);
	}

	.lead,
	.text {
		margin: 6px 0 0;
		max-width: 62ch;
		font-size: 14px;
		line-height: 1.6;
		color: var(--color-text-secondary);
	}

	.files {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(240px, 1fr));
		gap: 12px;
	}

	.file {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 12px;
		padding: 16px 20px;
		border: 1px solid var(--color-border);
		border-radius: 16px;
		background: var(--color-bg-primary);
		color: var(--color-text-muted);
		text-decoration: none;
		transition: all 200ms ease-out;
	}

	.file:hover {
		border-color: var(--color-border-hover);
		transform: translateY(-1px);
	}

	.file span {
		display: grid;
		gap: 4px;
		min-width: 0;
	}

	.file strong {
		font-size: 14px;
		color: var(--color-text-primary);
	}

	code {
		font: 12.5px/1.4 ui-monospace, SFMono-Regular, Menlo, monospace;
		color: var(--color-text-secondary);
		overflow-wrap: anywhere;
	}

	.card {
		display: grid;
		gap: 18px;
		padding: 24px;
		border: 1px solid var(--color-border);
		border-radius: 16px;
		background: var(--color-bg-primary);
	}

	.card-head {
		display: flex;
		align-items: flex-start;
		justify-content: space-between;
		gap: 20px;
	}

	.toggle {
		position: relative;
		flex-shrink: 0;
		width: 46px;
		height: 26px;
		padding: 0;
		border: 1px solid var(--color-border);
		border-radius: 999px;
		background: var(--color-bg-tertiary);
		cursor: pointer;
		transition: all 200ms ease-out;
	}

	.toggle.on {
		border-color: var(--color-primary);
		background: var(--color-primary);
	}

	.knob {
		position: absolute;
		top: 2px;
		left: 2px;
		width: 20px;
		height: 20px;
		border-radius: 999px;
		background: #fff;
		box-shadow: 0 1px 2px rgba(0, 0, 0, 0.2);
		transition: transform 200ms ease-out;
	}

	.toggle.on .knob {
		transform: translateX(20px);
	}

	.toggle:focus-visible,
	.secondary:focus-visible {
		outline: 2px solid var(--color-border-focus);
		outline-offset: 2px;
	}

	.facts {
		display: grid;
		gap: 12px;
		margin: 0;
	}

	.facts div {
		display: grid;
		gap: 2px;
	}

	dt {
		font-size: 12.5px;
		font-weight: 550;
		color: var(--color-text-muted);
	}

	dd {
		margin: 0;
		font-size: 14px;
		color: var(--color-text-primary);
	}

	dd a {
		text-decoration: none;
	}

	.secondary {
		display: inline-flex;
		align-items: center;
		gap: 8px;
		padding: 10px 18px;
		border: 1px solid var(--color-border);
		border-radius: 12px;
		background: transparent;
		color: var(--color-text-primary);
		font: 600 13.5px/1 ui-sans-serif, system-ui, sans-serif;
		cursor: pointer;
		transition: all 200ms ease-out;
	}

	.secondary:hover:not(:disabled) {
		background: var(--color-bg-tertiary);
		transform: translateY(-1px);
	}

	.error {
		margin: 0;
		font-size: 13.5px;
		color: var(--color-error);
	}

	.ok {
		margin: 0;
		font-size: 13.5px;
		color: var(--color-success);
	}

	.sr-only {
		position: absolute;
		width: 1px;
		height: 1px;
		overflow: hidden;
		clip: rect(0 0 0 0);
		white-space: nowrap;
	}
</style>
