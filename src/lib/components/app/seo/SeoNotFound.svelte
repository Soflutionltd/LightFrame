<!--
  LIGHTFRAME — Adresses demandées qui n'existent pas (404), pour les rediriger ou les écarter.
-->
<script lang="ts">
	import { enhance, type SubmitFunction } from '$app/forms';
	import { ArrowRight, X } from '#lib/components/icons.js';
	import type { NotFoundPath } from '#lib/db/redirects.js';
	import { m } from '#lib/paraglide/messages.js';
	import { getLocale } from '#lib/i18n.js';
	import { suggestDestination, type SitePage } from '#lib/utils/redirect-issues.js';

	let {
		entries,
		livePages,
		canManage,
		onredirect
	}: {
		entries: NotFoundPath[];
		livePages: SitePage[];
		canManage: boolean;
		onredirect: (path: string) => void;
	} = $props();

	let pending = $state<string | null>(null);
	let errors = $state<Record<string, string>>({});

	/** Adresse lisible : les caractères accentués apparaissent tels quels. */
	function readable(address: string): string {
		try {
			return decodeURI(address);
		} catch {
			return address;
		}
	}

	/** Redirection en un clic vers la page suggérée ; une erreur reste affichée sous l'adresse. */
	function redirectNow(path: string): SubmitFunction {
		return () => {
			pending = path;
			errors = Object.fromEntries(Object.entries(errors).filter(([key]) => key !== path));
			return async ({ result, update }) => {
				pending = null;
				await update();
				if (result.type === 'failure') {
					errors = { ...errors, [path]: String(result.data?.message ?? m.seo_redirect_refused()) };
				}
			};
		};
	}

	function formatDate(iso: string): string {
		return new Intl.DateTimeFormat(getLocale(), { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }).format(
			new Date(iso)
		);
	}
</script>

<section class="panel" aria-labelledby="notfound-title">
	<div>
		<h2 id="notfound-title">{m.seo_tab_notfound()}</h2>
		<p class="lead">{m.seo_notfound_lead()}</p>
	</div>

	{#if entries.length === 0}
		<p class="empty">{m.seo_notfound_empty()}</p>
	{:else}
		<ul class="list">
			{#each entries as entry (entry.path)}
				{@const suggestion = canManage ? suggestDestination(entry.path, livePages) : null}
				<li class="item">
					<div class="what">
						<code title={readable(entry.path)}>{readable(entry.path)}</code>
						<span class="meta">
							{entry.referrer
								? m.seo_notfound_hits_from({ count: entry.hits, date: formatDate(entry.last_seen_at), referrer: entry.referrer })
								: m.seo_notfound_hits({ count: entry.hits, date: formatDate(entry.last_seen_at) })}
						</span>
						{#if errors[entry.path]}<span class="error" role="alert">{errors[entry.path]}</span>{/if}
					</div>
					{#if canManage}
						<div class="actions">
							{#if suggestion}
								<form method="POST" action="?/addRedirect" use:enhance={redirectNow(entry.path)}>
									<input type="hidden" name="from" value={entry.path} />
									<input type="hidden" name="to" value={suggestion} />
									<input type="hidden" name="status" value="301" />
									<button type="submit" class="act act-main" disabled={pending === entry.path} title={readable(suggestion)}>
										{m.seo_notfound_redirect_to({ path: readable(suggestion) })} <ArrowRight size={14} />
									</button>
								</form>
								<button type="button" class="act" onclick={() => onredirect(entry.path)}>{m.seo_notfound_other()}</button>
							{:else}
								<button type="button" class="act" onclick={() => onredirect(entry.path)}>
									{m.seo_redirect_action()} <ArrowRight size={14} />
								</button>
							{/if}
							<form method="POST" action="?/dismissNotFound" use:enhance>
								<input type="hidden" name="path" value={entry.path} />
								<button class="icon-btn" type="submit" aria-label={m.seo_dismiss_path({ path: entry.path })} title={m.seo_dismiss()}>
									<X size={15} />
								</button>
							</form>
						</div>
					{/if}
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

	.empty {
		margin: 0;
		font-size: 14px;
		color: var(--color-text-secondary);
	}

	.list {
		list-style: none;
		margin: 0;
		padding: 0;
		border: 1px solid var(--color-border);
		border-radius: 16px;
		background: var(--color-bg-primary);
		overflow: hidden;
	}

	.item {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: 10px 20px;
		padding: 14px 20px;
	}

	.item + .item {
		border-top: 1px solid var(--color-border);
	}

	.what {
		display: grid;
		gap: 4px;
		min-width: 0;
	}

	.what code {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		overflow-wrap: normal;
	}

	.error {
		font-size: 12.5px;
		color: var(--color-error);
	}

	.act.act-main {
		max-width: 320px;
		overflow: hidden;
		text-overflow: ellipsis;
		background: var(--color-text-primary);
		border-color: var(--color-text-primary);
		color: var(--color-bg-primary);
	}

	.act.act-main:hover {
		background: var(--color-text-primary);
		opacity: 0.92;
	}

	.act:disabled {
		opacity: 0.6;
		cursor: wait;
	}

	code {
		font: 13px/1.4 ui-monospace, SFMono-Regular, Menlo, monospace;
		color: var(--color-text-primary);
		overflow-wrap: anywhere;
	}

	.meta {
		font-size: 12.5px;
		color: var(--color-text-secondary);
	}

	.actions {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 6px;
	}

	.act {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		padding: 8px 14px;
		border: 1px solid var(--color-border);
		border-radius: 10px;
		background: transparent;
		color: var(--color-text-primary);
		font: 550 13px/1 ui-sans-serif, system-ui, sans-serif;
		cursor: pointer;
		transition: all 180ms ease;
	}

	.act:hover {
		background: var(--color-bg-tertiary);
		transform: translateY(-1px);
	}

	.icon-btn {
		display: inline-flex;
		padding: 7px;
		border: 1px solid transparent;
		border-radius: 10px;
		background: transparent;
		color: var(--color-text-muted);
		cursor: pointer;
		transition: all 180ms ease;
	}

	.icon-btn:hover {
		border-color: var(--color-border);
		background: var(--color-bg-tertiary);
		color: var(--color-text-primary);
	}

	.act:focus-visible,
	.icon-btn:focus-visible {
		outline: 2px solid var(--color-border-focus);
		outline-offset: 2px;
	}
</style>
