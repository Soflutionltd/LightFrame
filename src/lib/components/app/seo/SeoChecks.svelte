<!--
  LIGHTFRAME — Liste des points vérifiés d'une page : à corriger d'abord, puis ce qui va bien.
-->
<script lang="ts">
	import { AlertCircle, Ban, Check } from '#lib/components/icons.js';
	import type { SeoCheck } from '#lib/utils/seo-audit.js';
	import { m } from '#lib/paraglide/messages.js';

	let { checks }: { checks: SeoCheck[] } = $props();

	const ORDER = { error: 0, warning: 1, ok: 2 } as const;
	let sorted = $derived([...checks].sort((a, b) => ORDER[a.level] - ORDER[b.level]));
</script>

<ul class="checks">
	{#each sorted as check (check.id)}
		<li class="check check-{check.level}">
			<span class="icon" aria-hidden="true">
				{#if check.level === 'error'}
					<Ban size={14} />
				{:else if check.level === 'warning'}
					<AlertCircle size={14} />
				{:else}
					<Check size={14} />
				{/if}
			</span>
			<span class="sr-only">
				{check.level === 'error' ? m.seo_level_error() : check.level === 'warning' ? m.seo_level_warning() : m.seo_level_ok()}
			</span>
			{check.label}
		</li>
	{/each}
</ul>

<style>
	.checks {
		list-style: none;
		margin: 0;
		padding: 0;
		display: grid;
		gap: 8px;
	}

	.check {
		display: flex;
		align-items: flex-start;
		gap: 10px;
		font-size: 13.5px;
		line-height: 1.5;
		color: var(--color-text-primary);
	}

	.icon {
		display: inline-flex;
		flex-shrink: 0;
		align-items: center;
		justify-content: center;
		width: 22px;
		height: 22px;
		border-radius: 999px;
	}

	.check-error .icon {
		background: var(--color-error-bg);
		color: var(--color-error);
	}

	.check-warning .icon {
		background: var(--color-warning-bg);
		color: #b45309;
	}

	:global([data-theme='dark']) .check-warning .icon {
		color: var(--color-warning-light);
	}

	.check-ok .icon {
		background: var(--color-success-bg);
		color: var(--color-success);
	}

	.check-ok {
		color: var(--color-text-secondary);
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
