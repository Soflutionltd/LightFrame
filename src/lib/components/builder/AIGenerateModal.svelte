<!--
  LIGHTFRAME — Génération de page par IA
  Prompt → blocs LightFrame (via /api/sites/:siteId/ai/generate-page).
-->
<script lang="ts">
	import { m } from '#lib/paraglide/messages.js';
	import { Sparkles, X, Loader2 } from '#lib/components/icons.js';
	import type { Block } from '#lib/types/index.js';

	let {
		open = false,
		siteId,
		oninsert,
		onclose
	}: {
		open?: boolean;
		siteId: string;
		oninsert: (blocks: Block[]) => void;
		onclose: () => void;
	} = $props();

	let prompt = $state('');
	let loading = $state(false);
	let errorMsg = $state<string | null>(null);

	const suggestions = [
		m.ed_ai_suggestion_home(),
		m.ed_ai_suggestion_about(),
		m.ed_ai_suggestion_exhibition()
	];

	async function generate() {
		const p = prompt.trim();
		if (!p || loading) return;
		loading = true;
		errorMsg = null;
		try {
			const res = await fetch(`/api/sites/${siteId}/ai/generate-page`, {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ prompt: p })
			});
			const body = (await res.json().catch(() => ({}))) as { blocks?: Block[]; message?: string };
			if (!res.ok) throw new Error(body.message || m.ed_ai_failed());
			if (!body.blocks?.length) throw new Error(m.ed_ai_empty());
			oninsert(body.blocks);
			prompt = '';
			onclose();
		} catch (e) {
			errorMsg = e instanceof Error ? e.message : m.ed_ai_failed();
		} finally {
			loading = false;
		}
	}
</script>

{#if open}
	<div
		class="ai-backdrop"
		role="presentation"
		onclick={(e) => {
			if (e.target === e.currentTarget && !loading) onclose();
		}}
	>
		<div class="ai-panel" role="dialog" aria-modal="true" aria-label={m.ed_ai_title()}>
			<div class="ai-head">
				<div class="ai-title"><Sparkles size={18} /> {m.ed_ai_title()}</div>
				<button class="ai-close" onclick={onclose} disabled={loading} aria-label={m.common_close()}><X size={18} /></button>
			</div>

			<p class="ai-hint">{m.ed_ai_hint()}</p>

			<textarea
				bind:value={prompt}
				rows="4"
				placeholder={m.ed_ai_placeholder()}
				disabled={loading}
				onkeydown={(e) => {
					// Entrée va à la ligne dans la demande ; Cmd ou Ctrl + Entrée la lance.
					if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
						e.preventDefault();
						void generate();
					}
				}}
			></textarea>

			<div class="ai-suggestions">
				{#each suggestions as s (s)}
					<button class="ai-chip" onclick={() => (prompt = s)} disabled={loading}>{s}</button>
				{/each}
			</div>

			{#if errorMsg}
				<p class="ai-error">{errorMsg}</p>
			{/if}

			<div class="ai-foot">
				<button class="ai-btn ghost" onclick={onclose} disabled={loading}>{m.common_cancel()}</button>
				<button class="ai-btn primary" onclick={generate} disabled={loading || !prompt.trim()}>
					{#if loading}<Loader2 size={15} /> {m.ed_ai_loading()}{:else}<Sparkles size={15} /> {m.ed_ai_action()}{/if}
				</button>
			</div>
		</div>
	</div>
{/if}

<style>
	.ai-backdrop {
		position: fixed;
		inset: 0;
		z-index: 1100;
		background: rgba(10, 12, 16, 0.32);
		display: flex;
		align-items: center;
		justify-content: center;
		padding: 24px;
	}
	.ai-panel {
		width: 100%;
		max-width: 560px;
		background: var(--glass-bg-active);
		border: 1px solid var(--glass-border);
		border-radius: var(--radius-2xl);
		box-shadow: var(--shadow-xl), inset 0 1px 0 var(--glass-highlight);
		padding: 22px;
		display: flex;
		flex-direction: column;
		gap: 14px;
		-webkit-backdrop-filter: blur(40px) saturate(190%);
		backdrop-filter: blur(40px) saturate(190%);
	}
	.ai-head {
		display: flex;
		align-items: center;
		justify-content: space-between;
	}
	.ai-title {
		display: inline-flex;
		align-items: center;
		gap: 8px;
		font: 700 16px/1 ui-sans-serif, system-ui, sans-serif;
		color: var(--color-text-primary, #0f172a);
	}
	.ai-close {
		display: inline-flex;
		width: 32px;
		height: 32px;
		align-items: center;
		justify-content: center;
		border: none;
		background: transparent;
		border-radius: 8px;
		color: var(--color-text-muted, #64748b);
		cursor: pointer;
	}
	.ai-close:hover:not(:disabled) {
		background: var(--color-bg-tertiary, #f1f5f9);
	}
	.ai-hint {
		margin: 0;
		font-size: 13px;
		color: var(--color-text-muted, #64748b);
	}
	textarea {
		width: 100%;
		padding: 12px 14px;
		border: 1px solid var(--color-border, #e2e8f0);
		border-radius: 12px;
		font: 400 14px/1.6 inherit;
		color: var(--color-text-primary, #0f172a);
		background: var(--color-bg-primary, #fff);
		resize: vertical;
		min-height: 92px;
		outline: none;
	}
	textarea:focus {
		border-color: var(--color-primary);
		box-shadow: 0 0 0 3px color-mix(in srgb, var(--color-primary) 12%, transparent);
	}
	.ai-suggestions {
		display: flex;
		flex-wrap: wrap;
		gap: 8px;
	}
	.ai-chip {
		padding: 6px 12px;
		border: 1px solid var(--color-border, #e2e8f0);
		border-radius: 999px;
		background: var(--color-bg-secondary, #f8fafc);
		color: var(--color-text-secondary, #475569);
		font-size: 12px;
		cursor: pointer;
		transition: all 120ms ease;
		text-align: left;
	}
	.ai-chip:hover:not(:disabled) {
		border-color: var(--color-primary);
		color: var(--color-primary-dark);
	}
	.ai-error {
		margin: 0;
		font-size: 13px;
		color: #dc2626;
		background: #fef2f2;
		border: 1px solid #fecaca;
		padding: 9px 12px;
		border-radius: 10px;
	}
	.ai-foot {
		display: flex;
		justify-content: flex-end;
		gap: 10px;
		margin-top: 2px;
	}
	.ai-btn {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		padding: 10px 18px;
		border-radius: 11px;
		font: 600 14px/1 ui-sans-serif, system-ui, sans-serif;
		cursor: pointer;
		border: 1px solid transparent;
		transition: all 150ms ease;
	}
	.ai-btn.primary {
		background: var(--color-primary);
		color: var(--color-on-primary);
	}
	.ai-btn.primary:hover:not(:disabled) {
		background: var(--color-primary-dark);
	}
	.ai-btn.primary:disabled {
		opacity: 0.55;
		cursor: not-allowed;
	}
	.ai-btn.ghost {
		background: transparent;
		color: var(--color-text-secondary, #475569);
		border-color: var(--color-border, #e2e8f0);
	}
	.ai-btn.ghost:hover:not(:disabled) {
		background: var(--color-bg-tertiary, #f1f5f9);
	}
</style>
