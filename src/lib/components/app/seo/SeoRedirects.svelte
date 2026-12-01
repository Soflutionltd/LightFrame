<!--
  LIGHTFRAME — Redirections du site : ajout manuel et liste (automatiques comprises).
-->
<script lang="ts">
	import { enhance } from '$app/forms';
	import { ArrowRight, Plus, Trash2 } from '#lib/components/icons.js';
	import type { Redirect } from '#lib/db/redirects.js';
	import { m } from '#lib/paraglide/messages.js';
	import { getLocale } from '#lib/i18n.js';

	let {
		redirects,
		canManage,
		from = $bindable(''),
		message = null
	}: {
		redirects: Redirect[];
		canManage: boolean;
		from?: string;
		message?: string | null;
	} = $props();

	let to = $state('');
	let saving = $state(false);

	/** Arrivée depuis une adresse introuvable : l'ancienne adresse est remplie, reste la destination. */
	function focusWhenPrefilled(node: HTMLInputElement) {
		if (from) node.focus();
	}

	function formatDate(iso: string): string {
		return new Intl.DateTimeFormat(getLocale(), { day: '2-digit', month: 'short', year: 'numeric' }).format(
			new Date(iso)
		);
	}
</script>

<section class="panel" aria-labelledby="redirects-title">
	<div>
		<h2 id="redirects-title">{m.seo_tab_redirects()}</h2>
		<p class="lead">{m.seo_redirects_lead()}</p>
	</div>

	{#if canManage}
		<form
			class="add"
			method="POST"
			action="?/addRedirect"
			use:enhance={() => {
				saving = true;
				return async ({ result, update }) => {
					saving = false;
					await update({ reset: false });
					if (result.type === 'success') {
						from = '';
						to = '';
					}
				};
			}}
		>
			<label class="field">
				<span>{m.seo_old_address()}</span>
				<input name="from" bind:value={from} placeholder={m.seo_ph_old()} required spellcheck="false" />
			</label>
			<span class="arrow" aria-hidden="true"><ArrowRight size={16} /></span>
			<label class="field">
				<span>{m.seo_new_address()}</span>
				<input name="to" bind:value={to} {@attach focusWhenPrefilled} placeholder={m.seo_ph_new()} required spellcheck="false" />
			</label>
			<label class="field field-status">
				<span>{m.seo_type()}</span>
				<select name="status">
					<option value="301">{m.seo_permanent()}</option>
					<option value="302">{m.seo_temporary()}</option>
				</select>
			</label>
			<button class="primary" type="submit" disabled={saving}>
				<Plus size={15} /> {m.seo_add()}
			</button>
		</form>
		{#if message}
			<p class="error" role="alert">{message}</p>
		{/if}
	{:else}
		<p class="note">{m.seo_redirects_readonly()}</p>
	{/if}

	{#if redirects.length === 0}
		<p class="empty">{m.seo_redirects_empty()}</p>
	{:else}
		<ul class="list">
			{#each redirects as redirect (redirect.id)}
				<li class="item">
					<div class="paths">
						<code>{redirect.from_path}</code>
						<ArrowRight size={14} />
						<code>{redirect.to_path}</code>
					</div>
					<div class="meta">
						<span class="tag">{redirect.source === 'auto' ? m.seo_auto() : m.seo_manual()}</span>
						<span class="tag">{redirect.status_code}</span>
						<span>
							{redirect.last_hit_at
								? m.seo_redirect_hits({ count: redirect.hits, date: formatDate(redirect.last_hit_at) })
								: m.seo_no_visits()}
						</span>
						{#if canManage}
							<form method="POST" action="?/deleteRedirect" use:enhance>
								<input type="hidden" name="id" value={redirect.id} />
								<button
									class="icon-btn"
									type="submit"
									aria-label={m.seo_delete_redirect({ path: redirect.from_path })}
									title={m.common_delete()}
								>
									<Trash2 size={15} />
								</button>
							</form>
						{/if}
					</div>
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

	.add {
		display: grid;
		grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr) auto auto;
		align-items: end;
		gap: 12px;
		padding: 20px;
		border: 1px solid var(--color-border);
		border-radius: 16px;
		background: var(--color-bg-primary);
	}

	.field {
		display: grid;
		gap: 6px;
		min-width: 0;
	}

	.field span {
		font-size: 12.5px;
		font-weight: 550;
		color: var(--color-text-secondary);
	}

	input,
	select {
		width: 100%;
		padding: 10px 12px;
		border: 1px solid var(--color-border);
		border-radius: 12px;
		background: var(--color-bg-secondary);
		color: var(--color-text-primary);
		font: 14px/1.3 ui-sans-serif, system-ui, sans-serif;
		transition: all 180ms ease;
	}

	input:focus,
	select:focus {
		outline: none;
		border-color: var(--color-border-focus);
		box-shadow: 0 0 0 3px var(--color-border-focus);
	}

	.arrow {
		display: inline-flex;
		padding-bottom: 12px;
		color: var(--color-text-muted);
	}

	.primary {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		padding: 11px 18px;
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

	.primary:focus-visible,
	.icon-btn:focus-visible {
		outline: 2px solid var(--color-border-focus);
		outline-offset: 2px;
	}

	.error {
		margin: -8px 0 0;
		font-size: 13.5px;
		color: var(--color-error);
	}

	.note,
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

	.paths {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 8px;
		min-width: 0;
		color: var(--color-text-muted);
	}

	code {
		font: 13px/1.4 ui-monospace, SFMono-Regular, Menlo, monospace;
		color: var(--color-text-primary);
		overflow-wrap: anywhere;
	}

	.meta {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 10px;
		font-size: 12.5px;
		color: var(--color-text-secondary);
	}

	.tag {
		padding: 3px 9px;
		border-radius: 999px;
		background: var(--color-bg-tertiary);
		font-weight: 600;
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
		background: var(--color-error-bg);
		color: var(--color-error);
	}

	@media (max-width: 760px) {
		.add {
			grid-template-columns: minmax(0, 1fr);
		}

		.arrow {
			display: none;
		}
	}
</style>
