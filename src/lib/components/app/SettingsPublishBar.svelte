<!--
  LIGHTFRAME — Publication des styles globaux et des menus.

  Styles et menus s'enregistrent en brouillon ; cette barre indique ce qui
  n'est pas encore en ligne et le publie en une fois (styles + tous les menus).
-->
<script lang="ts">
	import { ui } from '#lib/stores/ui.svelte.js';
	import { Check, Eye, Loader2, Upload } from '#lib/components/icons.js';
	import { getLocale } from '#lib/i18n.js';
	import { m } from '#lib/paraglide/messages.js';

	let {
		siteId,
		refreshKey = 0,
		previewHref = null
	}: {
		siteId: string;
		/** À incrémenter après chaque enregistrement pour relire l'état. */
		refreshKey?: number;
		/** Aperçu du site avec les brouillons (instance mono-site uniquement). */
		previewHref?: string | null;
	} = $props();

	let pendingStyles = $state(false);
	let pendingMenus = $state<string[]>([]);
	let loaded = $state(false);
	let publishing = $state(false);

	const listFormat = new Intl.ListFormat(getLocale(), { type: 'conjunction' });

	let pendingItems = $derived([...(pendingStyles ? [m.spb_styles()] : []), ...pendingMenus.map((name) => m.spb_menu({ name }))]);
	let pendingLabel = $derived(pendingItems.length ? listFormat.format(pendingItems) : '');

	async function loadStatus() {
		const res = await fetch(`/api/sites/${siteId}/publish-settings`);
		if (!res.ok) throw new Error(m.spb_read_failed());
		const body = (await res.json()) as { styles: boolean; menus: string[] };
		pendingStyles = body.styles;
		pendingMenus = body.menus;
		loaded = true;
	}

	$effect(() => {
		void refreshKey;
		loadStatus().catch((e) => ui.error(e instanceof Error ? e.message : String(e)));
	});

	async function publish() {
		publishing = true;
		try {
			const res = await fetch(`/api/sites/${siteId}/publish-settings`, { method: 'POST' });
			if (!res.ok) throw new Error(m.spb_publish_failed());
			await loadStatus();
			ui.success(m.spb_published());
		} catch (e) {
			ui.error(e instanceof Error ? e.message : m.spb_publish_failed());
		} finally {
			publishing = false;
		}
	}
</script>

{#if loaded}
	<div class="publish-bar" class:pending={pendingLabel}>
		<div class="status">
			{#if pendingLabel}
				<span class="dot" aria-hidden="true"></span>
				<p>
					<strong>{m.spb_unpublished()}</strong>
					<span>{m.spb_pending({ items: pendingLabel })}</span>
				</p>
			{:else}
				<Check size={16} />
				<p><span>{m.spb_all_live()}</span></p>
			{/if}
		</div>
		<div class="actions">
			{#if previewHref}
				<a class="btn ghost" href={previewHref} target="_blank" rel="noopener">
					<Eye size={15} /> {m.common_preview()}
				</a>
			{/if}
			{#if pendingLabel}
				<button type="button" class="btn primary" onclick={publish} disabled={publishing}>
					{#if publishing}<Loader2 size={15} class="spin" />{:else}<Upload size={15} />{/if}
					{m.spb_publish()}
				</button>
			{/if}
		</div>
	</div>
{/if}

<style>
	.publish-bar {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: 16px;
		margin: 24px 32px 0;
		padding: 16px 20px;
		background: var(--color-bg-secondary);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-xl, 16px);
		color: var(--color-text-secondary);
	}

	.publish-bar.pending {
		background: var(--color-warning-bg);
		border-color: rgba(245, 158, 11, 0.35);
	}

	.status {
		display: flex;
		align-items: center;
		gap: 12px;
		min-width: 0;
	}

	.status p {
		display: flex;
		flex-direction: column;
		gap: 2px;
		margin: 0;
		font-size: 13px;
		line-height: 1.5;
	}

	.status strong {
		color: var(--color-text-primary);
		font-weight: 600;
	}

	.dot {
		flex-shrink: 0;
		width: 8px;
		height: 8px;
		border-radius: 50%;
		background: var(--color-warning);
		box-shadow: 0 0 0 4px rgba(245, 158, 11, 0.2);
	}

	.actions {
		display: flex;
		flex-wrap: wrap;
		gap: 8px;
	}

	.btn {
		display: inline-flex;
		align-items: center;
		gap: 7px;
		padding: 9px 16px;
		border-radius: 12px;
		font-size: 13px;
		font-weight: 600;
		text-decoration: none;
		cursor: pointer;
		transition: all 150ms ease-out;
	}

	.btn.primary {
		background: var(--color-text-primary);
		color: var(--color-bg-primary);
		border: 1px solid transparent;
	}

	.btn.primary:hover:not(:disabled) {
		transform: translateY(-1px);
		opacity: 0.9;
	}

	.btn.primary:disabled {
		opacity: 0.6;
		cursor: default;
	}

	.btn.ghost {
		background: transparent;
		color: var(--color-text-secondary);
		border: 1px solid var(--color-border);
	}

	.btn.ghost:hover {
		border-color: var(--color-border-hover);
		color: var(--color-text-primary);
	}

	.btn :global(.spin) {
		animation: bar-spin 0.9s linear infinite;
	}

	@keyframes bar-spin {
		to {
			transform: rotate(360deg);
		}
	}
</style>
