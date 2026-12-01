<!--
  LIGHTFRAME - Catégories ou étiquettes des articles : compter, renommer, fusionner, retirer.
-->
<script lang="ts">
	import { enhance } from '$app/forms';
	import { Check, Edit, Trash2, X } from '#lib/components/icons.js';
	import { m } from '#lib/paraglide/messages.js';

	interface Term {
		name: string;
		posts: number;
		published: number;
	}

	let {
		terms,
		canEdit,
		form,
		kind,
		emptyText
	}: {
		terms: Term[];
		canEdit: boolean;
		form: { message?: string; done?: string } | null;
		kind: 'category' | 'tag';
		emptyText: string;
	} = $props();

	let editing = $state<string | null>(null);
	let draft = $state('');

	let mergeTarget = $derived(
		editing && draft.trim() && draft.trim() !== editing
			? terms.find((term) => term.name === draft.replace(/\s+/g, ' ').trim())
			: undefined
	);

	function startEdit(name: string) {
		editing = name;
		draft = name;
	}

	function postsLabel(term: Term): string {
		const total = m.taxo_posts({ count: term.posts });
		return term.published === term.posts ? total : m.taxo_posts_partial({ total, published: term.published });
	}

	function confirmRemove(term: Term) {
		return ({ cancel }: { cancel: () => void }) => {
			const question = (kind === 'category' ? m.taxo_remove_category_confirm : m.taxo_remove_tag_confirm)({
				count: term.posts,
				name: term.name
			});
			if (!confirm(question)) {
				cancel();
			}
			return async ({ update }: { update: () => Promise<void> }) => update();
		};
	}

	const submitRename = () => {
		return async ({ result, update }: { result: { type: string }; update: () => Promise<void> }) => {
			await update();
			if (result.type === 'success') editing = null;
		};
	};
</script>

{#if form?.message}
	<p class="notice" role="alert">{form.message}</p>
{:else if form?.done}
	<p class="notice notice-success" role="status">{form.done}</p>
{/if}

<section class="card">
	{#if terms.length === 0}
		<p class="empty">{emptyText}</p>
	{:else}
		<ul class="terms">
			{#each terms as term (term.name)}
				<li class="term">
					{#if editing === term.name}
						<form class="rename" method="POST" action="?/rename" use:enhance={submitRename}>
							<input type="hidden" name="from" value={term.name} />
							<label class="visually-hidden" for={`rename-${term.name}`}>{m.taxo_new_name()}</label>
							<input id={`rename-${term.name}`} name="to" bind:value={draft} maxlength="60" required />
							<button type="submit" class="primary"><Check size={14} /> {mergeTarget ? m.taxo_merge() : m.taxo_rename()}</button>
							<button type="button" class="ghost" onclick={() => (editing = null)} aria-label={m.common_cancel()}><X size={14} /></button>
							{#if mergeTarget}
								<p class="help">{m.taxo_merge_help({ count: term.posts, name: mergeTarget.name })}</p>
							{/if}
						</form>
					{:else}
						<span class="term-text">
							<span class="term-name">{term.name}</span>
							<span class="term-count">{postsLabel(term)}</span>
						</span>
						{#if canEdit}
							<span class="term-actions">
								<button type="button" class="ghost" onclick={() => startEdit(term.name)}><Edit size={14} /> {m.taxo_rename()}</button>
								<form method="POST" action="?/remove" use:enhance={confirmRemove(term)}>
									<input type="hidden" name="name" value={term.name} />
									<button type="submit" class="ghost" aria-label={m.taxo_remove_aria({ name: term.name })}><Trash2 size={14} /></button>
								</form>
							</span>
						{/if}
					{/if}
				</li>
			{/each}
		</ul>
	{/if}
</section>

<style>
	.card {
		display: flex;
		flex-direction: column;
		padding: 8px 24px;
		border-radius: 16px;
		border: 1px solid var(--color-border);
		background: var(--color-bg-primary);
	}

	.empty {
		margin: 0;
		padding: 24px 0;
		font-size: 13.5px;
		line-height: 1.6;
		color: var(--color-text-secondary);
	}

	.terms {
		margin: 0;
		padding: 0;
		list-style: none;
	}

	.term {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: 12px;
		padding: 14px 0;
		border-bottom: 1px solid var(--color-border);
	}

	.term:last-child {
		border-bottom: none;
	}

	.term-text {
		display: flex;
		flex-direction: column;
		gap: 2px;
		min-width: 0;
	}

	.term-name {
		font-size: 14px;
		font-weight: 600;
		color: var(--color-text-primary);
		overflow-wrap: anywhere;
	}

	.term-count {
		font-size: 12.5px;
		color: var(--color-text-secondary);
	}

	.term-actions {
		display: flex;
		align-items: center;
		gap: 4px;
	}

	.rename {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 8px;
		width: 100%;
	}

	.rename input {
		flex: 1 1 220px;
		min-width: 0;
		padding: 9px 12px;
		border-radius: 10px;
		border: 1px solid var(--color-border);
		background: var(--color-bg-primary);
		color: var(--color-text-primary);
		font: 400 14px/1.4 ui-sans-serif, system-ui, sans-serif;
	}

	.rename input:focus-visible {
		outline: 2px solid var(--color-border-focus);
		outline-offset: 1px;
	}

	.help {
		flex-basis: 100%;
		margin: 0;
		font-size: 12.5px;
		color: var(--color-text-secondary);
	}

	.primary,
	.ghost {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		border-radius: 999px;
		font: 600 13px/1 ui-sans-serif, system-ui, sans-serif;
		cursor: pointer;
		transition: opacity 180ms ease, background 180ms ease, transform 180ms ease;
	}

	.primary {
		padding: 10px 16px;
		border: none;
		background: var(--color-primary);
		color: var(--color-bg-primary);
	}

	.ghost {
		padding: 8px 10px;
		border: none;
		background: transparent;
		color: var(--color-text-secondary);
	}

	.primary:hover {
		opacity: 0.9;
	}

	.ghost:hover {
		background: var(--color-bg-tertiary);
	}

	.primary:active,
	.ghost:active {
		transform: scale(0.98);
	}

	.primary:focus-visible,
	.ghost:focus-visible {
		outline: 2px solid var(--color-border-focus);
		outline-offset: 2px;
	}

	.notice {
		margin: 0;
		padding: 10px 14px;
		border-radius: 12px;
		border: 1px solid rgba(180, 35, 24, 0.25);
		background: rgba(180, 35, 24, 0.06);
		color: var(--color-error);
		font-size: 13px;
		line-height: 1.5;
	}

	.notice-success {
		border-color: color-mix(in srgb, var(--color-success) 35%, transparent);
		background: color-mix(in srgb, var(--color-success) 8%, transparent);
		color: var(--color-text-primary);
	}

	.visually-hidden {
		position: absolute;
		width: 1px;
		height: 1px;
		overflow: hidden;
		clip: rect(0 0 0 0);
		white-space: nowrap;
	}

	@media (max-width: 768px) {
		.card {
			padding: 4px 16px;
		}
	}
</style>
