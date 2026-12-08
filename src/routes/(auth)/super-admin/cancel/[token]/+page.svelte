<!--
  LIGHTFRAME — Annuler un transfert du rôle de super administrateur.
-->
<script lang="ts">
	import { enhance } from '$app/forms';
	import { Loader2 } from '#lib/components/icons.js';
	import { m } from '#lib/paraglide/messages.js';
	import type { ActionData, PageData, SubmitFunction } from './$types';

	let { data, form }: { data: PageData; form: ActionData } = $props();

	let sending = $state(false);

	const submit: SubmitFunction = () => {
		sending = true;
		return async ({ update }) => {
			await update({ reset: false });
			sending = false;
		};
	};
</script>

<svelte:head>
	<title>{m.sa_cancel()} | Lightframe</title>
	<meta name="robots" content="noindex" />
</svelte:head>

{#if form && 'cancelled' in form && form.cancelled}
	<h1 class="auth-title">{m.sa_cancelled()}</h1>
{:else if data.state === 'invalid'}
	<h1 class="auth-title">{m.sa_page_invalid_title()}</h1>
	<p class="auth-subtitle">{m.sa_page_invalid_body()}</p>
{:else}
	<h1 class="auth-title">{m.sa_cancel_title({ site: data.siteName })}</h1>
	<p class="auth-subtitle">{m.sa_cancel_body({ email: data.email })}</p>
	{#if form && 'message' in form && form.message}
		<p class="auth-error" role="alert">{form.message}</p>
	{/if}
	<form class="auth-form" method="POST" use:enhance={submit}>
		<button type="submit" class="btn-primary" disabled={sending}>
			{#if sending}<Loader2 class="spin" size={20} aria-hidden="true" />{/if}
			{m.sa_cancel()}
		</button>
	</form>
{/if}

<style>
	.auth-title {
		margin: 0 0 8px;
		font-size: 1.5rem;
		font-weight: 700;
		letter-spacing: -0.025em;
		color: var(--color-text-primary);
		text-align: center;
	}

	.auth-subtitle {
		margin: 0 auto 24px;
		max-width: 38ch;
		font-size: 0.9375rem;
		line-height: 1.6;
		color: var(--color-text-secondary);
		text-align: center;
		overflow-wrap: anywhere;
	}

	.auth-error {
		margin: 0 0 20px;
		padding: 12px 14px;
		font-size: 0.875rem;
		color: var(--color-error);
		background: var(--color-error-bg);
		border: 1px solid rgba(239, 68, 68, 0.25);
		border-radius: var(--radius-md);
	}

	.auth-form {
		display: flex;
		flex-direction: column;
		gap: 20px;
	}

	.btn-primary {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		gap: 10px;
		padding: 14px 20px;
		font-size: 0.9375rem;
		font-weight: 600;
		color: var(--color-on-primary);
		border: none;
		border-radius: var(--radius-md);
		cursor: pointer;
		text-decoration: none;
		background: linear-gradient(135deg, var(--color-primary) 0%, var(--color-primary-dark) 100%);
		box-shadow: var(--shadow-sm);
		transition: transform var(--transition-fast), box-shadow var(--transition-fast), opacity var(--transition-fast);
	}

	.btn-primary:hover:not(:disabled) {
		transform: translateY(-1px);
		box-shadow: var(--shadow-md);
	}

	.btn-primary:disabled {
		opacity: 0.7;
		cursor: not-allowed;
		transform: none;
	}

	:global(.spin) {
		animation: spin 0.8s linear infinite;
	}

	@keyframes spin {
		to {
			transform: rotate(360deg);
		}
	}

	@media (prefers-reduced-motion: reduce) {
		:global(.spin) {
			animation: none;
		}
	}
</style>
