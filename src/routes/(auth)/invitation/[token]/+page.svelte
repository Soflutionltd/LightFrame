<!--
  LIGHTFRAME — Invitation à rejoindre un site.
-->
<script lang="ts">
	import { enhance } from '$app/forms';
	import { Eye, EyeOff, Loader2, Lock, User } from '#lib/components/icons.js';
	import { inSentence } from '#lib/i18n.js';
	import PasswordRules from '#lib/components/PasswordRules.svelte';
	import { m } from '#lib/paraglide/messages.js';
	import { MAX_PASSWORD, MIN_PASSWORD } from '#lib/utils/password-limits.js';
	import type { ActionData, PageData, SubmitFunction } from './$types';

	let { data, form }: { data: PageData; form: ActionData } = $props();

	/** Repère remplacé par l'adresse en gras, quelle que soit sa place dans la phrase traduite. */
	const EMAIL_SLOT = '\u0000';

	let sending = $state(false);
	let password = $state('');
	let confirm = $state('');
	let showPassword = $state(false);

	const submit: SubmitFunction = () => {
		sending = true;
		return async ({ update }) => {
			await update({ reset: false });
			sending = false;
		};
	};
</script>

<svelte:head>
	<title>{m.auth_invite_page()} | Lightframe</title>
	<meta name="robots" content="noindex" />
</svelte:head>

{#if data.state === 'invalid'}
	<h1 class="auth-title">{m.auth_invite_invalid_title()}</h1>
	<p class="auth-subtitle">{m.auth_invite_invalid_body()}</p>
{:else}
	<h1 class="auth-title">{m.auth_invite_join_title({ site: data.siteName })}</h1>
	{@const [beforeEmail, afterEmail] = m.auth_invite_as({ role: inSentence(data.roleLabel), email: EMAIL_SLOT }).split(EMAIL_SLOT)}
	<p class="auth-subtitle">{beforeEmail}<strong>{data.email}</strong>{afterEmail}</p>

	{#if form?.message}
		<p class="auth-error" role="alert">{form.message}</p>
	{/if}

	{#if data.state === 'create'}
		<form class="auth-form" method="POST" action="?/create" use:enhance={submit}>
			<div class="field">
				<label class="label" for="invite-name">{m.auth_your_name()}</label>
				<div class="input-wrap">
					<User class="input-icon" size={18} aria-hidden="true" />
					<input id="invite-name" name="name" class="input" autocomplete="name" maxlength="80" required disabled={sending} />
				</div>
			</div>
			<div class="field">
				<label class="label" for="invite-password">{m.auth_password()}</label>
				<div class="input-wrap">
					<Lock class="input-icon" size={18} aria-hidden="true" />
					<input id="invite-password" name="password" type={showPassword ? 'text' : 'password'} class="input with-toggle" autocomplete="new-password" minlength={MIN_PASSWORD} maxlength={MAX_PASSWORD} aria-describedby="invite-rules" bind:value={password} required disabled={sending} />
					<button type="button" class="toggle-pw" aria-controls="invite-password invite-confirm" aria-pressed={showPassword} aria-label={showPassword ? m.auth_hide_password() : m.auth_show_password()} title={showPassword ? m.auth_hide_password() : m.auth_show_password()} onclick={() => (showPassword = !showPassword)}>
						{#if showPassword}<EyeOff size={18} aria-hidden="true" />{:else}<Eye size={18} aria-hidden="true" />{/if}
					</button>
				</div>
			</div>
			<div class="field">
				<label class="label" for="invite-confirm">{m.auth_confirm_password()}</label>
				<div class="input-wrap">
					<Lock class="input-icon" size={18} aria-hidden="true" />
					<input id="invite-confirm" name="confirm" type={showPassword ? 'text' : 'password'} class="input" autocomplete="new-password" minlength={MIN_PASSWORD} maxlength={MAX_PASSWORD} aria-describedby="invite-rules" bind:value={confirm} required disabled={sending} />
				</div>
			</div>
			<PasswordRules id="invite-rules" {password} {confirm} />
			<button type="submit" class="btn-primary" disabled={sending}>
				{#if sending}<Loader2 class="spin" size={20} aria-hidden="true" />{/if}
				{m.auth_create_my_account()}
			</button>
			<p class="hint center">{m.auth_invite_next()}</p>
		</form>
	{:else if data.state === 'join'}
		<form class="auth-form" method="POST" action="?/join" use:enhance={submit}>
			<button type="submit" class="btn-primary" disabled={sending}>
				{#if sending}<Loader2 class="spin" size={20} aria-hidden="true" />{/if}
				{m.auth_join_site()}
			</button>
		</form>
	{:else}
		<p class="auth-subtitle">{m.auth_invite_existing()}</p>
		<a class="btn-primary" href={data.loginHref}>{m.auth_sign_in()}</a>
	{/if}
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

	.auth-subtitle strong {
		color: var(--color-text-primary);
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

	.field {
		display: flex;
		flex-direction: column;
		gap: 8px;
	}

	.label {
		font-size: 0.8125rem;
		font-weight: 600;
		color: var(--color-text-primary);
	}

	.hint {
		margin: 0;
		font-size: 0.8125rem;
		color: var(--color-text-muted);
	}

	.hint.center {
		text-align: center;
	}

	.input-wrap {
		position: relative;
		display: flex;
		align-items: center;
	}

	.input.with-toggle {
		padding-right: 44px;
	}

	/* Œil : affiche ou masque les mots de passe tapés. */
	.toggle-pw {
		position: absolute;
		top: 50%;
		right: 8px;
		display: grid;
		place-items: center;
		width: 32px;
		height: 32px;
		padding: 0;
		border: none;
		border-radius: var(--radius-md);
		background: none;
		color: var(--color-text-muted);
		cursor: pointer;
		transform: translateY(-50%);
		transition: color var(--transition-fast);
	}

	.toggle-pw:hover {
		color: var(--color-text-secondary);
	}

	.toggle-pw:focus-visible {
		outline: 2px solid var(--color-border-focus);
		outline-offset: 1px;
	}

	:global(.input-icon) {
		position: absolute;
		left: 14px;
		color: var(--color-text-muted);
		pointer-events: none;
	}

	.input {
		width: 100%;
		padding: 12px 14px 12px 44px;
		font-size: 0.9375rem;
		color: var(--color-text-primary);
		background: var(--color-bg-primary);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-md);
		outline: none;
		transition: border-color var(--transition-fast), box-shadow var(--transition-fast);
	}

	.input:focus {
		border-color: var(--color-primary);
		box-shadow: 0 0 0 3px var(--color-border-focus);
	}

	.input:disabled {
		opacity: 0.65;
		cursor: not-allowed;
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
